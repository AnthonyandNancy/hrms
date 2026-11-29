# FactoryHR V2.5 Remediation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Do not begin Coding until the user explicitly approves this plan.

**Status:** WAITING FOR APPROVAL — no project source code has been modified.

**Plan date:** 2026-11-28

**Repository:** `D:\code\ai\factoryHR`

**Baseline HEAD:** `980c6de2054bae2a4d172ebb8f2fda3690362af3`

**Business authority:** `FactoryHR_V2.5整改包.zip`, with `980c6de` as the archived source baseline. V2.4 payroll rules, history protection, permissions, clean installation and non-conflicting capabilities remain in force.

---

# Implementation Plan

## 1. Goal

### 1.1 Target

Deliver the approved FactoryHR V2.5 remediation as a single auditable implementation program that:

- turns the product back into an internal HR administration back office;
- separates the authenticated management actor from the managed employee subject;
- makes employees business objects that do not require IAM accounts;
- replaces manual foreign-key text entry with real, permission-scoped object selection;
- implements reusable, versioned Excel/CSV import with preview, execution, error files and audit;
- upgrades the UI to the V2.5 Element Plus design system and shared primitives;
- preserves V2.4 payroll rules, versioned facts, historical snapshots and published-payroll protection;
- closes all 21 modules and all 37 registered routes with real data, permissions, downstream assertions and browser evidence.

### 1.2 Explicitly out of scope

- No new SaaS, multi-company tenant model, employee self-service portal or external employee login.
- No replacement of the V2.4 payroll rule engine, calculation semantics or snapshot model.
- No direct database clearing, destructive data reset or deletion of business history.
- No cross-module raw table writes to bypass domain services.
- No fabricated frontend data, fake “success” states, hidden admin shortcuts or weakened authorization.
- No unrestricted database target or server-file import path exposed to the web.
- No production rollout without a measured GO/NO-GO result.
- No unrelated refactoring or future-only abstraction.

### 1.3 Success criteria

The implementation is complete only when all of the following are true:

- [ ] All 21 modules have a signed module record in `docs/implementation/v25/Mxx/`.
- [ ] Every one of the 37 current routes has a documented disposition and real browser evidence.
- [ ] The 1081 rows in `06/07` and 162 rows in `12` are each dispositioned with evidence; no candidate is skipped because an old gate passed.
- [ ] Employee import, department/position import, contract import, attendance/punch import, leave opening, compensation and candidate import work through real API, real database and real browser flows.
- [ ] Import preview performs zero business writes; committed imports are idempotent and permission-revalidated.
- [ ] Every management write has an explicit actor, managed subject or domain record subject, capability, data scope and audit evidence.
- [ ] An employee can be created, managed, scheduled, evaluated, trained and paid without an IAM account.
- [ ] An HR with no employment can log in and manage authorized employees.
- [ ] An HR who is also an employee can explicitly select themself as the managed subject, while self-approval remains governed by the workflow policy.
- [ ] Direct `self` APIs are retired or explicitly retained only for genuine integration/security use; normal management pages do not depend on them.
- [ ] Published payroll, confirmed time facts and historical versions remain unchanged by later master-data edits.
- [ ] Real MySQL/Redis/private storage, real API and real Playwright E2E pass on a clean install and an upgraded V2.4 database.
- [ ] `pnpm gate:all` and the real browser suite pass; an unexecuted or failed check is recorded as `BLOCKED` or `FAIL`, never `PASS`.
- [ ] Final system result is `GO` only when all evidence above is present; otherwise the result is `NO-GO`.

---

## 2. Current Understanding

### 2.1 Baseline and environment facts

| Item | Confirmed fact |
|---|---|
| Git HEAD | `980c6de2054bae2a4d172ebb8f2fda3690362af3` |
| Working tree | Only untracked `dist/` before this plan |
| V2.5 archive scan | 212 Vue files, 37 routes, 176 statically reachable Vue files, 1081 row candidates, 162 supplemental candidates |
| Current runtime image | `factoryhr/php-app:v24-main-d475670`, one commit behind HEAD |
| Current database | Isolated MySQL with 176 tables, 101 migrations, synthetic demo rows; not a clean-install proof |
| PHP | 8.4.28 |
| Node / pnpm | 24.19.0 / 10.34.5 |
| Existing tests | 369 backend test files, 115 frontend unit files, 17 real E2E spec files |
| Current full gate | `pnpm gate:all` exists but its E2E stage only does Playwright `--list`; it is not a real browser execution |

**Important:** the current running image does not include the final HEAD migration `2026_11_28_001520_backfill_installation_state_for_upgrades`. A fresh image and migration replay must be completed before browser acceptance is counted.

### 2.2 Current implementation and call chains

#### Routing and page resolution

- `frontend/src/router/registry.ts` is the single 37-entry page registry.
- `frontend/src/router/pageComponents.ts` resolves base, domain and fallback loaders.
- `frontend/src/modules/{people,platform,reporting,talent,payroll,time}/pages/index.ts` map registry keys to real Vue components.
- Several `frontend/src/modules/people/pages/*.vue` files are thin compatibility wrappers; the real pages live in `modules/people/{employees,departments,positions,lifecycle,contracts}/pages`.
- `frontend/src/layouts/AppShell.vue` consumes `session.navigation`, which comes from the registry and IAM grants.

#### Management actor vs employee subject

- `backend/app/Modules/Time/Http/TimeRequestScope.php::selfEmployment()` resolves the caller’s own employment by default.
- `AttendanceController::month()` and `correct()` default to the caller employment.
- `LeaveController` uses self for balances, preview, requests and cancel.
- `LeaveOnBehalfController` has explicit subject handling but rejects `actor employment === subject employment`.
- `OvertimeRequestController::store()` takes subject from `selfEmployment()`.
- `TravelController::store()`, `change()`, `cancel()` derive subject from `selfEmploymentId()`.
- `PayrollPayslipController::mine()` / `show()` expose only self payslips.
- `WorkspaceController` projects the current user’s own profile, attendance, leave, payslips, requests and notices.
- `RoleTemplateCatalog` grants `EMPLOYEE` self-service capabilities, and `RolePageAssignmentCatalog` maps EMPLOYEE to self business pages.

#### Data and state ownership

- Frontend page state is local `ref/computed` state in each workspace.
- Session capabilities come from `frontend/src/stores/session`.
- People owns person, employment, assignment, terms, contract and onboarding data.
- Organization owns the org tree, positions, grades and headcount.
- Time owns attendance, punches, schedules, leave, overtime and travel facts.
- Payroll owns compensation versions, payroll runs, snapshots, payslips and corrections.
- Workflow owns cases, decisions and effect execution status.
- Reporting owns projections and exports, not source records.
- Engagement owns notices, notification delivery and read evidence.

#### Import

- The only employee-import endpoint is `GET /v1/employee-imports`; it lists persisted `employee_import_batches`.
- `EmployeeImportDrawer.vue` only lists results.
- `employee_import_batches` stores status/name/counts/errors, not a general import job/row model.
- `Platform/Migration/Importers/*` and `MigrationRunner` provide CSV parsing, validation, staging and reconciliation reuse.
- `DatabaseMigrationTarget` performs direct `DB::table` writes across domains and must remain CLI-only; it must not become a web write path.
- No XLSX parser is installed in backend or frontend dependencies.

#### UI foundation

- `frontend/src/styles/main.css` still uses the old teal tokens and sets `.el-drawer { --el-drawer-padding-primary: 0; }`.
- `frontend/src/components/DataTable.vue` still contains a native `<table>`.
- `frontend/src/shared/ui/FormDrawer.vue` and `FormDialog.vue` are minimal fixed-width shells.
- `frontend/src/shared/ui/PageShell.vue` has no full loading/empty/error/forbidden/partial contract.
- `scripts/audit_ui_primitives.mjs` only scans part of `modules` and uses string search, not a Vue SFC/template AST.
- No `EmployeePicker`, `DepartmentPicker`, `PositionPicker`, `ContractPicker`, `SalarySchemePicker`, `BusinessForm`, `SearchPanel` or `ImportWizard` exists.

### 2.3 Confirmed impact boundary

Directly impacted areas:

1. `frontend/src/router/registry.ts`, page model, navigation, registry-generated action manifest.
2. `frontend/src/layouts/AppShell.vue`, login/dashboard samples, theme tokens and shared UI primitives.
3. `frontend/src/modules/people/**`, `modules/time/**`, `modules/payroll/**`, `modules/talent/**`, `modules/reporting/**`, `modules/platform/**`.
4. `backend/app/Modules/{People,Organization,Time,Payroll,Workflow,IAM,Reporting,Engagement,Platform,Talent}/**`.
5. `backend/routes/api.php`, `docs/openapi/openapi.yaml`, generated API/types/action artifacts.
6. `backend/database/migrations/` for forward-only import, permissions and management-subject support.
7. `backend/tests/**`, `frontend/tests/unit/**`, `frontend/tests/e2e/real/**`, `package.json` and Playwright configuration.
8. Governance docs, module plans, evidence and disposition matrices under `docs/`.

### 2.4 Known specification-to-code conflicts

1. V2.5 removes employee self-service, while current code/tests still require it.
   - Resolution: keep account security and management workbench; migrate business self paths to management semantics; rewrite self tests rather than deleting coverage.
2. V2.5 requires employee import preview/commit, while current code only lists batches.
   - Resolution: build the import platform on the existing batch table and domain services; do not expose migration raw targets.
3. V2.5 permits an employee without immediate compensation configuration, while onboarding currently requires `terms.salary_minor`.
   - Resolution: add an explicit “compensation pending” state and keep payroll-blocking behavior; do not silently create zero salary.
4. V2.5 requires object selectors, while several forms still accept manual internal IDs.
   - Resolution: introduce shared pickers and server-side revalidation; remove manual fallback.
5. V2.5 requires management payslips, while only self routes exist.
   - Resolution: add an independently authorized management query/detail/export surface; do not broaden the self routes.
6. `LeaveOnBehalfController` rejects actor==subject although V2.5 explicitly permits an HR to manage themself as an employee.
   - Resolution: remove that specific rejection while preserving management capability, explicit subject and anti-self-approval controls.
7. V2.4 final acceptance remains `NO-GO`.
   - Resolution: no V2.4 PASS is reused as V2.5 evidence; all browser and real-stack checks must be re-executed.

---

## 3. Implementation Steps

### Step 1: Freeze the exact V2.5 baseline and create isolated environments

#### Target

- Files:
  - `docs/implementation/v25/00-baseline.md`
  - `docs/implementation/v25/00-baseline/` evidence logs
  - `docs/plans/v25/00-baseline.md`
  - V2.5 archive checksum/manifest record
- Modules:
  - Docker Compose runtime, MySQL/Redis/MinIO, backend migration state, frontend build.
- Scripts/references:
  - `deploy/scripts/docker_up.sh`
  - `backend/artisan`
  - repository `AGENTS.md`
  - V2.5 archive scripts `11_可复现Vue静态审计脚本.py`, `13_补充静态审计脚本.py`

#### Current Behavior

- HEAD is `980c6de`.
- The running image is `d475670`, not the exact current HEAD.
- The active MySQL instance contains synthetic demo data and is not a clean-install environment.
- The archive scans were run successfully outside the repo and matched package counts, but their evidence is not yet committed under a V2.5 evidence directory.

#### Change

1. Record the V2.5 ZIP SHA-256, archive manifest, HEAD, branch, working-tree state and migration list.
2. Rebuild backend/frontend images from the exact current HEAD.
3. Create two isolated application/database environments:
   - clean install: one initial superadmin, required dictionaries/capabilities/config, no business demo records;
   - upgraded database: restore a V2.4-compatible synthetic backup, run forward migrations, preserve employees/contracts/payroll history.
4. Run the bundled V2.5 scan scripts with `PYTHONUTF8=1` into `docs/implementation/v25/00-baseline/`.
5. Save `/v1/health`, `/v1/meta`, migration status, table counts, login results and route snapshot.
6. Record the exact commands and exit codes for every check.
7. If the runtime cannot be rebuilt, record `BLOCKED` and stop before any browser claim.

#### Reason

Every later module and E2E result must be bound to one exact source revision, one exact image and one auditable database state. A stale running image would invalidate downstream evidence.

#### Risk

- Image rebuilding may disturb the current local demo stack.
- A V2.4-compatible synthetic backup may not exist in the repo.
- Migration replay may reveal MySQL-only differences not visible under SQLite.
- The 37-route snapshot can drift if generated artifacts are not committed with the same revision.

#### Verification

- `git rev-parse HEAD` equals `980c6de2054bae2a4d172ebb8f2fda3690362af3`.
- Package/rebuilt image labels point to the same HEAD.
- `GET /v1/health` returns `status=ok` and `db/cache/storage=true`.
- `php artisan migrate:status` has no pending migration for the selected environment.
- Clean-install counts show one initial superadmin and no employee/business demo records.
- Rerun `11`/`13` scripts; counts must match 212/37/1081/162 unless a deliberate source change is recorded with a new baseline.
- `docker compose ps` shows all required services healthy.
- Evidence paths are added to `docs/implementation/v25/00-baseline.md`.

---

### Step 2: Establish V2.5 governance, ADR, page/action model and permission contract

#### Target

- Files:
  - `AGENTS.md`
  - `docs/adr/0040-v25-management-actor-subject-ui-and-import.md`
  - `docs/02-permissions.md`
  - `docs/03-data-model.md`
  - `docs/09-test-acceptance.md`
  - `frontend/src/shared/navigation/pageModel.ts`
  - `frontend/src/router/registry.ts`
  - `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`
  - `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`
  - `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`
  - `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`
  - `docs/openapi/openapi.yaml`
- Generated artifacts:
  - `docs/generated/page-actions.json`
  - `frontend/src/generated/pageActions.ts`
  - `frontend/src/generated/api.ts`
  - `backend/app/Modules/IAM/Authorization/pageActions.generated.php`

#### Current Behavior

- The page model and registry describe self-service and application semantics in several routes.
- `EMPLOYEE` still receives self-service capabilities and page assignments.
- Management payroll, management overtime/travel and import capabilities do not yet have complete route/action contracts.
- The action manifest generator is the single source for page actions, but new actions cannot be added until the route/OpenAPI contract exists.

#### Change

1. Add an Accepted ADR that records:
   - management actor vs employee subject;
   - employee accounts are not automatic;
   - no employee self-service portal;
   - Element Plus remains the only UI library;
   - import uses versioned templates and owning domain services;
   - self routes are retired only after consumer checks.
2. Update `AGENTS.md` with non-negotiable V2.5 rules:
   - actor comes only from the authenticated session;
   - subject comes from explicit selection or an owning domain record;
   - no raw cross-domain table writes;
   - no imported IAM accounts/passwords/roles;
   - no published payroll mutation through UI/import.
3. Define capability changes before route changes:
   - add management payslip read/export capability only if the existing `payroll.payslip.read` cannot cover it;
   - add explicit management overtime/travel/attendance commands where current `SELF` capabilities cannot express the management action;
   - add import orchestration capabilities per domain;
   - keep `iam.session.manage` SELF for account security.
4. Update page model semantics and registry labels:
   - `/attendance`: “员工考勤”;
   - `/leave`: “请假管理”;
   - `/overtime`: “加班管理”;
   - `/travel`: “出差管理”;
   - retain detail routes and existing deep links;
   - do not reintroduce the 155 legacy entries.
5. Define the OpenAPI 3.1 contract and negative cases for every new route before implementation.
6. Regenerate action/API artifacts and update capability/page matrices.
7. Add capability and page-model tests that fail if a new route lacks an OpenAPI operation, capability, action or negative test.

#### Reason

The plan must not grow permissions opportunistically. The management subject model, import permissions and UI actions need one contract so backend, frontend, tests and generated artifacts cannot drift.

#### Risk

- Capability changes can break current role templates and test fixtures.
- Removing EMPLOYEE grants before management routes exist would lock out existing accounts.
- Generated artifacts may be stale due to CRLF or missing OpenAPI updates.
- Page label changes may break route-coverage or navigation tests.

#### Verification

- `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --filter='CapabilityCatalogTest|RoleTemplate|RolePage|OpenApi|ActionManifestParity|PagePermissionCoverage' --colors=never`
- `php artisan capability:audit`
- `php artisan arch:test`
- `node deploy/scripts/openapi-lint.mjs`
- `pnpm openapi:validate`
- `pnpm openapi:generate`
- `pnpm openapi:check`
- `pnpm actions:check`
- `node scripts/audit_action_manifest.mjs`
- `pnpm typecheck`
- Negative tests: every new route has no-capability, revoked-role, cross-scope and unauthenticated cases.

---

### Step 3: Replace the UI audit and establish the V2.5 design system shell

#### Target

- Files:
  - `scripts/audit_ui_primitives.mjs`
  - `scripts/audit_page_components.mjs`
  - `scripts/tests/audit_ui_primitives.test.mjs`
  - `frontend/src/styles/main.css`
  - `frontend/src/main.ts`
  - `frontend/src/layouts/AppShell.vue`
  - `frontend/src/views/LoginView.vue`
  - `frontend/src/modules/reporting/pages/DashboardPage.vue`
  - New: `frontend/src/shared/theme/tokens.css`
  - New: `frontend/src/shared/theme/element-theme.css`
  - New: `frontend/src/shared/theme/motion.css`

#### Current Behavior

- `audit_ui_primitives.mjs` scans only selected modules, skips most components and uses string matching.
- `main.css` still uses old teal tokens and globally sets drawer padding to zero.
- The shell is dark-teal and still exposes self-oriented labels.
- No local token files exist under `shared/theme`.

#### Change

1. Replace the UI primitive audit with a Vue SFC compiler/template AST traversal over all `frontend/src` SFCs.
2. Scan for:
   - raw input/select/textarea/button/form/table/details;
   - direct ElDrawer/ElDialog outside approved primitives;
   - manual foreign-key text inputs;
   - native date/month/time controls;
   - free-text business codes where a selector is required;
   - hardcoded colors, spacing, `transition: all`, global `.el-*` resets and `!important`;
   - deprecated self wording and fake employee-portal copy.
3. Add an exception registry with reason, owner and expiry for legitimate semantic HTML, chart SVG, encapsulated primitives and test fixtures.
4. Add fixtures that prove all old violations fail the gate.
5. Add `frontend/src/shared/theme/` with the V2.5 tokens from 02:
   - primary `#646cff`, hover `#535bf2`, light `#eef0ff`;
   - layout, surface, text, secondary text, border, status, spacing, radius, shadow and font tokens;
   - Element Plus variable mappings;
   - reduced-motion behavior.
6. Remove `.el-drawer { --el-drawer-padding-primary: 0; }` and replace with scoped primitive styles.
7. Rebuild the app shell:
   - 224/64 px sidebar, white surface, grouped menus, selected-child state, breadcrumb;
   - 56 px topbar with management notifications/account/logout;
   - no employee self-service module;
   - permission filtering remains server/session driven.
8. Complete the login and dashboard visual sample before migrating other pages.
9. Record 1440×900, 1920×1080, 1280×720 and 1024×768 screenshots plus computed padding for the sample.

#### Reason

UI problems are systemic across 212 Vue files. Changing individual pages without a single token source, primitive contract and AST gate would both miss defects and create inconsistent pages.

#### Risk

- An AST gate can create false positives for legitimate HTML.
- Global theme changes affect every page and can cause contrast, layout or table overflow regressions.
- Removing drawer padding globally can expose existing forms that depend on zero padding.
- Visual reference-site reproduction is not guaranteed; the approved numeric tokens are the target.

#### Verification

- `node scripts/audit_ui_primitives.mjs` fails on the pre-change fixtures and passes only with explicit exceptions.
- `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm build`.
- Login and dashboard screenshots at all four widths.
- Computed drawer body left/right padding is at least 24 px, and at least 16 px at narrow widths.
- No horizontal overflow outside table scroll containers.
- Keyboard focus, Escape, dialog focus return, reduced-motion and 200% zoom checks.
- No external CDN or font dependency in the network log.

---

### Step 4: Implement shared UI primitives and the data table contract

#### Target

- Files:
  - `frontend/src/shared/ui/PageShell.vue`
  - `frontend/src/shared/ui/FormDialog.vue`
  - `frontend/src/shared/ui/FormDrawer.vue`
  - New: `frontend/src/shared/ui/BusinessForm.vue`
  - New: `frontend/src/shared/ui/SearchPanel.vue`
  - `frontend/src/components/DataTable.vue`
  - `frontend/src/components/PageHeader.vue`
  - `frontend/src/components/EmptyState.vue`
  - `frontend/src/components/ErrorState.vue`
  - `frontend/src/components/LoadingState.vue`
- Tests:
  - `frontend/tests/unit/PageShell.spec.ts`
  - `frontend/tests/unit/pageErrorIntegration.spec.ts`
  - new `frontend/tests/unit/sharedUiPrimitives.spec.ts`
  - new `frontend/tests/unit/dataTableContract.spec.ts`

#### Current Behavior

- `PageShell` only renders title, description, actions and body.
- `FormDialog`/`FormDrawer` use fixed widths and simple confirm events.
- `DataTable` renders a native table and local search.
- Error/empty/loading components exist but have no shared page-state contract.

#### Change

1. Expand `PageShell`:
   - title, description, breadcrumb, actions;
   - loading, empty, error, forbidden, partial states;
   - slot contract for actions and body;
   - no API/technical strings in normal UI.
2. Expand `FormDialog` and `FormDrawer`:
   - sizes sm 480, md 640, lg 800, responsive max width;
   - fixed header/body/footer;
   - body flex/scroll and 24 px padding;
   - busy locking and duplicate-submit prevention;
   - dirty-state close guard for overlay/Esc/X/cancel/route;
   - focus trap and focus restore;
   - server 422 field mapping, 409 conflict reload prompt, 403 no retry loop;
   - backward-compatible `confirm` event while existing callers migrate.
3. Expand `BusinessForm`:
   - ElForm/ElFormItem validation;
   - top or 120 px labels;
   - two-column gap 16, one column on narrow screens;
   - field error binding and submit/retry behavior.
4. Expand `SearchPanel`:
   - inline ElForm filters;
   - reset/query;
   - query-string whitelist serialization;
   - page reset on filter change;
   - filters restored on navigation.
5. Convert `DataTable` internals to ElTable/ElTableColumn/ElPagination while preserving:
   - `columns`, `rows`, `total`, `page`, `pageSize`, `rowKey`, slots;
   - pagination emits;
   - search and toolbar slots;
   - empty/skeleton/error states;
   - add selection, sorting, fixed action column and accessible table caption.
6. Update one sample page to consume the new contract before mass migration.
7. Add component tests for close protection, field errors, loading lock, pagination events, slot rendering, accessible labels and keyboard behavior.

#### Reason

Every module in this plan needs the same form, list, search and overlay behavior. Implementing them once avoids module-specific reimplementations and satisfies the V2.5 interaction contract.

#### Risk

- Existing tests and pages depend on the old DataTable DOM; selectors may break.
- Dirty-close guard can interfere with successful save/close order.
- Focus trapping can conflict with Element Plus teleported poppers.
- Global changes to DataTable may alter page layouts.

#### Verification

- `pnpm test:unit -- --run frontend/tests/unit/sharedUiPrimitives.spec.ts frontend/tests/unit/dataTableContract.spec.ts`
- Existing `PageShell`, `pageErrorIntegration`, `EmployeeListPage`, `ContractWorkspace`, `PayrollWorkspace` unit tests pass after migration.
- Manual/Playwright checks: open drawer, submit invalid, receive 422, correct field, close dirty, reopen, save, focus returns.
- `pnpm typecheck`, `pnpm lint`, `pnpm build`.
- `node scripts/audit_ui_primitives.mjs` passes with approved exceptions only.

---

### Step 5: Add real object pickers and server-side reference validation

#### Target

- New:
  - `frontend/src/shared/ui/pickers/EmployeePicker.vue`
  - `frontend/src/shared/ui/pickers/DepartmentPicker.vue`
  - `frontend/src/shared/ui/pickers/PositionPicker.vue`
  - `frontend/src/shared/ui/pickers/ContractPicker.vue`
  - `frontend/src/shared/ui/pickers/SalarySchemePicker.vue`
- Modify:
  - `frontend/src/api/http.ts`
  - `frontend/src/api/contracts.ts`
  - `frontend/src/modules/people/contracts/components/ContractFormDrawer.vue`
  - `frontend/src/modules/people/employees/components/EmployeeCreateDrawer.vue`
  - `frontend/src/modules/people/departments/components/DepartmentFormDrawer.vue`
  - `frontend/src/modules/people/departments/components/DepartmentMembersPanel.vue`
  - `frontend/src/modules/people/positions/components/PositionFormDrawer.vue`
  - `frontend/src/modules/people/lifecycle/components/MovementFormDrawer.vue`
  - `frontend/src/modules/time/attendance/components/AttendanceSchedulePanel.vue`
  - `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`
  - `frontend/src/modules/time/overtime/pages/OvertimeWorkspacePage.vue`
  - `frontend/src/modules/time/travel/pages/TravelWorkspacePage.vue`
  - `frontend/src/modules/payroll/components/PayrollConfigPanel.vue`
  - `frontend/src/modules/platform/components/SettingsFileTab.vue`
- Backend:
  - Existing People/Organization/Payroll controllers and queries where a submitted reference must be rechecked.
  - Add purpose-specific lookup only if the existing list endpoints cannot return the required minimal shape.

#### Current Behavior

- Contract form has a manual `employment_id` fallback when the employee directory is empty.
- Payroll configuration accepts a free-text employee relation ID and scheme code.
- Attendance schedule accepts a raw employment ID.
- Leave on-behalf accepts a raw employment ID.
- Overtime/travel pages still default to self/application semantics.
- No shared picker contract exists.

#### Change

1. Define a common picker contract:
   - value is the real ID (`employmentId`, `orgUnitId`, `positionId`, contract version ID, scheme version ID);
   - display includes real names and business numbers;
   - employee number remains a zero-padded string;
   - no manual-ID fallback;
   - separate loading/empty/error/forbidden states.
2. Implement `EmployeePicker`:
   - search by name/employee number;
   - department tree, status, business date and page filters;
   - single and multiple selection;
   - cross-page selection retained;
   - 300 ms debounce with request sequence cancellation;
   - page sizes 20/50;
   - minimal fields: id, employee number, name, department, position, status, hire date.
3. Implement `DepartmentPicker`:
   - ElTreeSelect or tree dialog;
   - full path and code;
   - invalid/disabled node behavior;
   - reject self and descendants when moving a department.
4. Implement `PositionPicker`:
   - department-scoped list;
   - grade/status;
   - clear selection when department changes.
5. Implement `ContractPicker`:
   - first select employee, then restrict contracts to same employment and effective date;
   - changing employee clears contract.
6. Implement `SalarySchemePicker`:
   - active/version/effective period;
   - no retired scheme for new binding.
7. Replace manual ID fields in the listed pages.
8. Backend submit validation must reject:
   - non-existent reference;
   - out-of-scope reference;
   - disabled/invalid-at-date reference;
   - employee/contract/position mismatch;
   - scheme not effective for the target date.
9. Add tests for empty list, 403, network failure, debounce race, cross-page selection, cleared parent, disabled object, and malicious direct ID submission.

#### Reason

V2.5 treats business references as real entities, not text. This also prevents wrong-employee contracts, wrong-department assignments and payroll records tied to an arbitrary typed ID.

#### Risk

- Employee list endpoint currently exposes fields that may need purpose-based minimization.
- Large departments/employees can stress the client if pagination is not server-side.
- Picker state can become stale after a role change or department move.
- Replacing manual fields can expose missing backend lookup support.

#### Verification

- `pnpm test:unit -- --run` for picker and form tests.
- `pnpm typecheck`, `pnpm lint`, `pnpm build`.
- Backend integration:
  - in-scope employee returns 200;
  - out-of-scope employment returns 403/404;
  - disabled/archived employee rejected for new schedules;
  - contract from another employee rejected;
  - retired scheme rejected for new binding;
  - missing department/position rejected.
- Playwright: search by employee number, select across pages, clear parent, see empty/403/retry.
- No form in scope retains `employment_id`/`scheme_code` free-text fallback.

---

### Step 6: Build the single import platform and domain handlers

#### Target

- Migration:
  - `backend/database/migrations/2026_11_28_XXXXXX_create_v25_import_platform.php`
- New backend module:
  - `backend/app/Modules/Platform/Imports/Http/Controllers/ImportController.php`
  - `backend/app/Modules/Platform/Imports/Services/ImportJobService.php`
  - `backend/app/Modules/Platform/Imports/Services/ImportValidationService.php`
  - `backend/app/Modules/Platform/Imports/Services/ImportTemplateRegistry.php`
  - `backend/app/Modules/Platform/Imports/Contracts/ImportDomainHandler.php`
  - `backend/app/Modules/Platform/Imports/Models/ImportJob.php`
  - `backend/app/Modules/Platform/Imports/Models/ImportRow.php`
- Domain handlers:
  - `backend/app/Modules/People/Imports/EmployeeImportHandler.php`
  - `backend/app/Modules/Organization/Imports/DepartmentImportHandler.php`
  - `backend/app/Modules/Organization/Imports/PositionImportHandler.php`
  - `backend/app/Modules/People/Imports/ContractImportHandler.php`
  - `backend/app/Modules/Time/Imports/PunchImportHandler.php`
  - `backend/app/Modules/Time/Imports/LeaveOpeningImportHandler.php`
  - `backend/app/Modules/Payroll/Imports/CompensationImportHandler.php`
  - `backend/app/Modules/Payroll/Imports/BenefitImportHandler.php`
  - `backend/app/Modules/Talent/Imports/CandidateImportHandler.php`
- Existing reusable services:
  - `backend/app/Modules/Platform/Services/LocalPrivateFileStore.php`
  - `backend/app/Modules/Platform/Services/IdempotencyService.php`
  - `backend/app/Modules/Platform/Services/AuditService.php`
  - `backend/app/Modules/Platform/Migration/Importers/*`
  - `backend/app/Modules/Platform/Migration/Services/MigrationRunner.php`
  - `backend/app/Modules/People/Services/OnboardingDraftService.php`
  - `backend/app/Modules/People/Services/CreateEmployeeService.php`
  - `backend/app/Modules/Time/Services/PunchService.php`
  - `backend/app/Modules/Talent/Services/RecruitmentFunnelService.php`
- Frontend:
  - New `frontend/src/shared/ui/ImportWizard.vue`
  - `frontend/src/modules/people/employees/components/EmployeeImportDrawer.vue`
  - `frontend/src/modules/people/employees/pages/EmployeeListPage.vue`
  - Other module pages that gain import/download-template actions.
- Contracts:
  - `backend/routes/api.php`
  - `docs/openapi/openapi.yaml`
  - generated API/action artifacts.

#### Current Behavior

- Employee import is a read-only batch list.
- No upload, template download, preview, execute, retry, error download or import history.
- Existing migration importers support six CSV domains but are CLI-oriented and use raw DB targets.
- No XLSX dependency or generic import-row model exists.
- `employee_import_batches` is the only import table and lacks job/row-level semantics.

#### Change

1. Extend `employee_import_batches` forward-only or create a new `import_jobs` head table if the existing table cannot safely hold all domains. Do not edit already-merged migrations.
2. Add `import_rows` with:
   - job, source row, external key, normalized JSON;
   - validation status, error code, entity type/id, result, retryability;
   - timestamps and audit actor.
3. Add template schema/version registry:
   - backend owns Chinese headers and stable keys;
   - generated `填写数据`, `填写说明`, `可选字典`, `模板信息`;
   - `.xlsx` default, UTF-8 CSV optional;
   - reject macros, external links, formulas, duplicate/unknown/missing columns.
4. Enforce limits:
   - 10 MB file;
   - 10,000 data rows;
   - 100 columns;
   - bounded compression expansion.
5. Add APIs:
   - `GET /v1/imports/types/{type}/template?mode=create`;
   - `POST /v1/imports/jobs`;
   - `POST /v1/imports/jobs/{id}/validate`;
   - `POST /v1/imports/jobs/{id}/commit`;
   - `GET /v1/imports/jobs/{id}`;
   - `GET /v1/imports/jobs/{id}/errors`;
   - `POST /v1/imports/jobs/{id}/retry-failed`.
6. State machine:
   - `UPLOADED → VALIDATING → INVALID|READY → RUNNING → SUCCEEDED|PARTIAL|FAILED|CANCELLED`.
7. Preview:
   - zero business writes;
   - returns total, new, update, skipped, error, source row, field, old/new value, conflict;
   - binds actor, file hash, schema version, scope and expiry;
   - no business writes from parsing or validation.
8. Commit:
   - requires preview hash and idempotency key;
   - reauthenticates actor and rechecks capability/scope;
   - revalidates references and concurrency;
   - executes each row through the owning domain command/service;
   - records success/failure per row and never claims file-wide atomicity unless truly provided.
9. Error file:
   - private storage, authorization, safe escaping of `= + - @`;
   - no sensitive full rows in logs.
10. Domain handlers:
   - employee handler calls onboarding/profile services, never raw table writes;
   - department handler topologically orders parent/child and rejects missing parents/cycles;
   - position handler resolves department/grade;
   - contract handler resolves employment and contract version;
   - punch handler calls PunchService with external-key idempotency;
   - leave opening uses ledger service;
   - compensation uses compensation service;
   - benefit uses benefit service;
   - candidate uses `RecruitmentFunnelService`.
11. Add `ImportWizard`:
   - template selection;
   - upload;
   - preview table with counts/errors;
   - explicit confirm;
   - result, batch number, links, error download, retry;
   - refresh/recover job;
   - close/retry behavior with unsaved guard.
12. Add import history UI in employee list and `SystemAuditPage` or the dedicated import-history view.

#### Reason

This is the common foundation for first-time data migration and daily batch records. Directly writing tables would violate one-writer-per-table, bypass lifecycle/audit and risk duplicate payroll/time facts.

#### Risk

- Adding an XLSX dependency requires lockfile and PHP extension review.
- A generic import model can conflict with existing `employee_import_batches`; migration must be forward-only.
- File upload is a security-sensitive surface (zip bombs, formulas, malicious names).
- Partial success semantics need explicit UI and audit language.
- Reusing migration parsers must not import their cross-domain raw target.

#### Verification

- Backend feature tests:
  - invalid template/version/columns rejected;
  - formula/macro/external link rejected;
  - oversized file/row/column rejected;
  - preview leaves business tables unchanged;
  - repeated upload/job commit is idempotent;
  - permission revoked between preview and commit returns 403;
  - unknown department/out-of-scope employee rejects row or batch according to mode;
  - partial failure reports exact rows;
  - error file download is authorized and escaped;
  - no IAM user is created from employee import.
- Frontend tests:
  - wizard step transitions, errors, retry, close guard, refresh/resume.
- Real browser:
  - upload 10-row synthetic employee file, preview, commit, verify employee count and zero new users;
  - upload again, verify no duplicate employees;
  - correct one bad row and re-import only that row.
- `php artisan arch:test` must prove handlers do not use raw cross-domain table writes.

---

### Step 7: M01/M19 — management workbench, account/employee separation and self-service retirement

#### Target

- Backend:
  - `backend/app/Modules/IAM/Http/Controllers/WorkspaceController.php`
  - `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`
  - `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`
  - IAM authorization migration for existing EMPLOYEE bindings
  - `backend/routes/api.php` self-route disposition
- Frontend:
  - `frontend/src/views/WorkspaceView.vue`
  - `frontend/src/layouts/AppShell.vue`
  - `frontend/src/modules/platform/pages/AccountSecurityPage.vue`
  - `frontend/src/modules/platform/pages/SystemUsersPage.vue`
  - `frontend/src/modules/platform/pages/SystemRolesPage.vue`
  - `frontend/src/modules/platform/components/UserCreateDialog.vue`
  - `frontend/src/modules/platform/components/UserRoleDrawer.vue`
  - `frontend/src/router/registry.ts`
- Tests:
  - `backend/tests/Feature/Authorization/WorkspaceProjectionTest.php`
  - `backend/tests/Feature/IAM/SelfServiceWorkspaceTest.php`
  - `backend/tests/Feature/Authorization/NoActiveEmploymentTest.php`
  - `frontend/tests/unit/WorkspaceHome.spec.ts`
  - `frontend/tests/unit/selfServiceMerge.spec.ts`
  - `frontend/tests/e2e/real/self-service.spec.ts`
  - new management actor/subject tests.

#### Current Behavior

- `/v1/me/workspace` returns the caller’s personal profile, attendance, leave balances, requests, payslips and notices.
- `WorkspaceView.vue` renders “我的工作台”, personal profile, personal attendance, personal leave and payslip panel.
- `EMPLOYEE` template has self-service grants and page assignments.
- No-employment accounts receive an empty personal projection rather than a management workbench.
- `payroll.payslip.read.self` and self leave/attendance/travel routes remain active.

#### Change

1. Replace `WorkspaceController::show()` with a management projection:
   - management tasks and approvals;
   - authorized dashboard shortcuts;
   - recent notices relevant to management accounts;
   - no personal employee data requirement;
   - no active employment required.
2. Update `/workspace` UI:
   - remove personal profile, personal attendance, personal balances, personal requests, personal payslips and “my training”;
   - retain account security and management task links;
   - show “not linked to an employee” without blocking the workspace.
3. Remove self business capabilities from new role templates:
   - no default EMPLOYEE self portal template;
   - keep `iam.session.manage` SELF for password/session/MFA.
4. Add a forward-only migration for existing role bindings:
   - pure employee accounts: revoke self business grants / disable business access while preserving user and historical actor references;
   - mixed management accounts: remove obsolete self grants but do not auto-upgrade them to COMPANY;
   - no account or employee history deletion.
5. Remove or explicitly reject self-only business routes after confirming no consumer remains:
   - leave self request/cancel/preview if management command replaces it;
   - attendance month/self correction if management records replace it;
   - payslip self routes after management payslips exist;
   - retain genuine external/device/API identities with dedicated authorization.
6. Rewrite, not delete, self tests:
   - management workbench with no employment;
   - employee without account can be managed;
   - revoked role immediately rejected;
   - direct old self route behavior is explicit;
   - an HR who is also an employee can be selected as subject.
7. Update account page copy and links so it is clearly account security, not an employee portal.
8. Update page role assignment matrix and docs.

#### Reason

This is the highest-level product correction in V2.5. If the management actor still resolves to a personal employee projection, every later module will keep defaulting to self.

#### Risk

- Existing self accounts may lose access unexpectedly if migration is too aggressive.
- Mixed accounts can accidentally be elevated if old self grants are replaced with COMPANY grants.
- Historical actor IDs and audit references must survive.
- Removing routes before UI consumers migrate creates 404/403 regressions.
- `iam.session.manage` must remain available for account security.

#### Verification

- Backend:
  - superadmin/HR/payroll/auditor with no employment can log in and load workspace;
  - employee-only account cannot use management business routes;
  - mixed account keeps only explicitly granted management capabilities;
  - revoked role immediately fails;
  - account security still works.
- Frontend:
  - workspace contains no personal leave/attendance/payslip shortcuts;
  - account page still changes password/sessions;
  - navigation reflects real grants.
- Playwright:
  - login as no-employment HR;
  - open workspace, management task and employee list;
  - login as employee-only account and verify no management portal.
- Database:
  - employee count is unchanged;
  - user count is unchanged;
  - no role auto-escalation;
  - historical binding/audit rows are retained.

---

### Step 8: M04–M08 — employees, organization, positions, movements and contracts

#### Target

- People:
  - `frontend/src/modules/people/employees/**`
  - `frontend/src/modules/people/contracts/**`
  - `frontend/src/modules/people/lifecycle/**`
  - `backend/app/Modules/People/**`
  - `backend/app/Modules/Lifecycle/**`
- Organization:
  - `frontend/src/modules/people/departments/**`
  - `frontend/src/modules/people/positions/**`
  - `backend/app/Modules/Organization/**`
- Contracts and generated artifacts:
  - `backend/routes/api.php`
  - `docs/openapi/openapi.yaml`
  - `docs/generated/page-actions.json`
  - `frontend/src/generated/pageActions.ts`

#### Current Behavior

- Employee create/edit uses native form controls and raw department/position digits.
- Employee import is only a batch list.
- Onboarding requires a salary term and creates an approval case.
- Department member changes and head assignments still accept manual employment IDs.
- Position forms and qualification panels use raw inputs/selects.
- Movement form uses multiple manual IDs and date inputs.
- Contract form falls back to a manual employee ID when the directory is empty.
- Contract detail/creation does not consistently enforce employment, date and version relationship in the UI.

#### Change

1. M04 Employees:
   - use PageShell/BusinessForm/ElForm;
   - department/position pickers;
   - employee number text preserving leading zeros;
   - money input converted to integer minor units;
   - compensation fields only for authorized users;
   - explicit “compensation pending” state with payroll-blocking semantics;
   - atomic onboarding path preserved;
   - employee import entry point uses ImportWizard;
   - detail page uses ElDescriptions and timeline/tabbed subresources;
   - archive/restore remains separate from normal status editing.
2. M05 Departments:
   - tree/detail/members layout;
   - parent department picker;
   - head/member EmployeePicker;
   - member change invokes assignment/lifecycle command;
   - cycle/self-subtree rejection;
   - department import with topological parent/child validation.
3. M06 Positions:
   - department/grade/qualification/headcount forms;
   - position and grade import;
   - invalid/retired positions excluded from new assignments;
   - historical positions readable.
4. M07 Movements:
   - employee/target department/target position/manager/scheme pickers;
   - effective-date controls;
   - approval/effect timeline;
   - retry effect;
   - salary change delegates to the same M13/M07 command;
   - historical import separated from new approvals.
5. M08 Contracts:
   - remove manual employee fallback;
   - employee picker first, then contract version/date;
   - same employment/date relationship revalidated server-side;
   - renew/amend/terminate/activate lifecycle;
   - attachments and version history;
   - contract import through shared job model and People service.
6. Update downstream assertions:
   - new employee appears in downstream pickers;
   - new department/position appears in employee and recruitment selectors;
   - contract appears in employee detail and compensation context;
   - no account is created by employee import.

#### Reason

M04–M08 are the master-data source for all later modules. If these forms accept arbitrary IDs or create partial employees, downstream time and payroll data becomes unreliable.

#### Risk

- Existing onboarding tests may depend on required salary terms.
- Employee schemas contain encrypted PII; imports must preserve privacy/redaction.
- Department move can affect authorization scopes and historical reporting.
- Contract lifecycle changes can affect payroll snapshot validation.
- Employee archive/restore must not break historical records or actor references.

#### Verification

- Backend feature tests:
  - employee creation with compensation pending does not create a zero salary;
  - payroll snapshot reports missing compensation as a blocker;
  - employee import does not create IAM users;
  - unknown department/position is rejected;
  - department cycle/parent checks;
  - contract cross-employee or invalid dates rejected;
  - movement future effect does not apply today;
  - contract version history preserved.
- Frontend unit tests:
  - form validation, picker clearing, money conversion, import wizard, error retention.
- Playwright:
  - create synthetic employee, verify downstream employee picker and contract form;
  - import employee `0007`, verify count and no account;
  - move department and verify as-of history;
  - renew contract and verify old snapshot unchanged.
- `pnpm gate:all` relevant frontend/backend gates.

---

### Step 9: M09–M12 — attendance, leave, overtime and travel as managed subjects

#### Target

- Backend:
  - `backend/app/Modules/Time/Http/TimeRequestScope.php`
  - `backend/app/Modules/Time/Http/Controllers/AttendanceController.php`
  - `backend/app/Modules/Time/Http/Controllers/AttendanceRecordController.php`
  - `backend/app/Modules/Time/Http/Controllers/AttendanceOpsController.php`
  - `backend/app/Modules/Time/Http/Controllers/LeaveController.php`
  - `backend/app/Modules/Time/Http/Controllers/LeaveOnBehalfController.php`
  - `backend/app/Modules/Time/Http/Controllers/OvertimeRequestController.php`
  - `backend/app/Modules/Time/Http/Controllers/TravelController.php`
  - Time services listed below.
- Frontend:
  - `frontend/src/modules/time/attendance/**`
  - `frontend/src/modules/time/leave/**`
  - `frontend/src/modules/time/overtime/**`
  - `frontend/src/modules/time/travel/**`
- Tests:
  - `backend/tests/Feature/Time/AttendanceOperationsTest.php`
  - `backend/tests/Feature/Time/AttendanceCorrectionTest.php`
  - `backend/tests/Feature/Time/LeavePolicyAndOnBehalfTest.php`
  - `backend/tests/Feature/Time/OvertimeRequestTest.php`
  - `backend/tests/Feature/Time/TravelRequestTest.php`
  - `backend/tests/Feature/Time/TravelChangeTest.php`
  - `frontend/tests/unit/AttendanceWorkspace.spec.ts`
  - `frontend/tests/unit/LeaveWorkspace.spec.ts`
  - `frontend/tests/unit/OvertimeWorkspaceTabs.spec.ts`
  - `frontend/tests/unit/TravelWorkspace.spec.ts`
  - real E2E time specs.

#### Current Behavior

- Attendance starts on “my” and uses manual employment/org IDs.
- Attendance correction defaults to the session employment.
- Leave starts on “mine”; on-behalf rejects actor==subject.
- Overtime list/create default to self.
- Travel list defaults to `my`; store/change/cancel derive subject from self.
- Editing a subject does not consistently clear old balances/preview.
- Several pages still contain “我的” tabs and self wording.

#### Change

1. Attendance:
   - default to management employee attendance;
   - month/employee/department/exception filters;
   - raw punch detail remains read-only;
   - correction and schedule commands require explicit subject or record-derived subject;
   - schedule uses ElTable + batch EmployeePicker + Shift/date range + preflight;
   - close/reopen/recalculate keep period-lock and audit behavior;
   - device/import paths keep dedicated service identity.
2. Leave:
   - management ledger, balances, preview, on-behalf, cancel/revoke;
   - explicit EmployeePicker required;
   - allow `actor employment === subject employment` for management registration;
   - still enforce management capability, scope and anti-self-approval;
   - changing employee clears balances/preview/conflicts;
   - leave opening/history import through the import platform.
3. Overtime:
   - management list/create/confirm/approve/settle;
   - explicit employee subject;
   - reuse `OvertimeRequestService::apply` and `confirm`;
   - enforce PAY/TIMEOFF exclusivity and freeze rules.
4. Travel:
   - management list/create/change/cancel/expense;
   - store requires explicit employee subject;
   - change/cancel load record and derive subject;
   - approved/completed only publish facts;
   - prevent overlapping leave/schedule and duplicate expense/subsidy.
5. Remove self-only tabs and self defaults in the listed pages.
6. Update navigation copy from “我的打卡/申请” to management names.
7. Keep historical self data readable through management views.

#### Reason

Time facts feed payroll, leave balances and attendance closure. A UI-only rename would leave the backend silently operating on the logged-in employee and produce wrong payroll inputs.

#### Risk

- Changing default subject can break existing tests and current callers.
- Employee selection can expose cross-scope records if server validation is incomplete.
- Actor==subject management registration must not create a self-approval hole.
- Attendance close/reopen and payroll freeze interactions are sensitive.
- Travel change/cancel must not trust a client-supplied subject.

#### Verification

- Backend:
  - no-employment HR can list/manage authorized employees;
  - cross-scope subject returns 404/403;
  - HR who is also an employee can be explicitly selected;
  - self approval remains blocked by workflow policy;
  - attendance close blocks ordinary correction;
  - overtime PAY/TIMEOFF cannot double-count;
  - travel change derives subject from record and preserves history.
- Frontend:
  - default tabs and labels are management views;
  - employee change clears stale balance/preview;
  - no manual employment ID fields remain;
  - empty/forbidden/error states use shared components.
- Playwright:
  - HR with no employment registers leave for another employee;
  - HR selects self as subject and can submit but not self-approve;
  - schedule and punch import drive day results and closure;
  - travel create/change/cancel produces downstream facts once.

---

### Step 10: M13–M14 — payroll management and benefits

#### Target

- Backend:
  - `backend/app/Modules/Payroll/Http/Controllers/PayrollPayslipController.php`
  - `backend/app/Modules/Payroll/Http/Controllers/PayrollRunController.php`
  - `backend/app/Modules/Payroll/Http/Controllers/CompensationController.php`
  - `backend/app/Modules/Payroll/Services/{SnapshotService,PayrollRunService,CompensationService,BenefitService}.php`
  - `backend/routes/api.php`
  - `docs/openapi/openapi.yaml`
- Frontend:
  - `frontend/src/modules/payroll/**`
  - `frontend/src/modules/platform/pages/BenefitsPage.vue`
  - `frontend/src/modules/platform/components/StatutoryParametersPanel.vue`
- Tests:
  - `backend/tests/Feature/Payroll/PayrollWorkspaceTest.php`
  - `backend/tests/Feature/Payroll/PayrollHttpLifecycleTest.php`
  - `backend/tests/Feature/Payroll/PayrollSnapshotTest.php`
  - `backend/tests/Feature/Payroll/CompensationTest.php`
  - `backend/tests/Feature/Payroll/BenefitTest.php`
  - `frontend/tests/unit/PayrollWorkspace.spec.ts`
  - `frontend/tests/unit/PayrollWorkspaceTabs.spec.ts`
  - `frontend/tests/unit/BenefitsWorkspace.spec.ts`
  - payroll real E2E.

#### Current Behavior

- Payroll config manually accepts employment ID and scheme code.
- Payroll run member selection uses manual IDs/weak context.
- Payslip API is self-only.
- Payroll UI focuses on the current user’s payslip and published-run shortcuts.
- Benefits page uses manual employee references in places.
- Snapshot and rule engine already enforce V2.4 arithmetic and historical immutability.

#### Change

1. Compensation:
   - EmployeePicker → ContractPicker → SalarySchemePicker;
   - effective-date and personal parameters;
   - money input converts yuan to integer minor units;
   - server rejects cross-employee contracts and retired schemes.
2. Payroll runs:
   - member picker, preflight blockers, lock/calculate/review/approve/publish/correct;
   - no client-supplied internal IDs;
   - preserve V2.4 state machine and snapshots.
3. Management payslips:
   - add management list/detail/print/export under a distinct route and capability;
   - filter by run/employee/period;
   - only published payslips;
   - P3 field policy and export reauthorization;
   - do not widen the old self route.
4. Update `PayrollPayslipsPanel`:
   - management list, not self;
   - explicit employee/run/period filters;
   - masked fields show “已按字段权限隐藏”, never zero.
5. Benefits:
   - EmployeePicker + BenefitPlanPicker;
   - effective dates and versions;
   - enrollment transactions and reversal through BenefitService;
   - salary inputs remain contractual and frozen in snapshots.
6. Add negative tests:
   - HR without payroll capability cannot access management payslips;
   - auditor sees only authorized fields;
   - cross-run/employee direct request fails;
   - published payroll cannot be changed by later master data;
   - missing compensation/contract/attendance blocks calculation rather than zero-filling.

#### Reason

V2.5 requires management payroll work without employee logins. The current self-only payslip chain and manual IDs contradict both payroll authority and historical protection.

#### Risk

- Payroll is the highest-risk data domain; a UI change can accidentally alter snapshot/publish semantics.
- Management payslip filters can leak out-of-scope amounts if backend scoping is incomplete.
- Benefits and time inputs can affect already-calculated drafts; published snapshots must stay immutable.
- Reusing self routes would weaken P3 authorization.

#### Verification

- Backend focused tests for snapshot, lifecycle, payslip, compensation and benefits.
- Permission negative tests for direct management payslip and export requests.
- Playwright:
  - payroll specialist with no employment views authorized payslips;
  - unauthorized HR receives 403/404;
  - publish a synthetic run, then change employee data and confirm published amounts unchanged;
  - inspect masked fields and export fields.
- `php artisan capability:audit`, `arch:test`, OpenAPI and action-manifest gates.

---

### Step 11: M15–M18 — performance, recruitment, training, notices and notifications

#### Target

- Talent:
  - `frontend/src/modules/talent/performance/**`
  - `frontend/src/modules/talent/recruiting/**`
  - `frontend/src/modules/talent/training/**`
  - `backend/app/Modules/Talent/**`
- Engagement:
  - `frontend/src/modules/reporting/pages/NoticesPage.vue`
  - `frontend/src/modules/reporting/components/NoticeComposer.vue`
  - `frontend/src/modules/reporting/components/NoticeDetailDrawer.vue`
  - `frontend/src/modules/platform/pages/NotificationsPage.vue`
  - `backend/app/Modules/Engagement/**`
- Tests:
  - `backend/tests/Feature/Talent/*`
  - `backend/tests/Feature/Lifecycle/Performance*`
  - `backend/tests/Feature/Engagement/*`
  - `frontend/tests/unit/PerformanceWorkspace.spec.ts`
  - `frontend/tests/unit/RecruitmentWorkspace.spec.ts`
  - `frontend/tests/unit/TrainingWorkspaceTabs.spec.ts`
  - `frontend/tests/unit/NoticesAudience.spec.ts`
  - relevant real E2E.

#### Current Behavior

- Performance and training pages use manual employee/record IDs in places.
- Candidate import is text-row input, with existing service-level row reporting.
- Notices and notifications still carry self/employee-portal assumptions.
- Several pages assume employees are login users.

#### Change

1. Performance:
   - employee/cycle/indicator pickers;
   - create cycle, participants, scores, calibration/results, appeals;
   - no employee account required;
   - published result only feeds payroll when mapping is enabled.
2. Recruitment:
   - requisition department/position/owner selectors;
   - candidate import through ImportWizard using `RecruitmentFunnelService`;
   - candidate detail/offer/accept/convert;
   - duplicate conversion idempotent;
   - no employee/account is created before conversion;
   - conversion creates explicit downstream tasks for contract/compensation.
3. Training:
   - program/course/session/plan forms;
   - EmployeePicker for enrollment/attendance/exam/completion;
   - no manual enrollment ID;
   - import historical attendance/results through shared job model where supported;
   - completion history is visible on employee profile.
4. Notices:
   - employee/department audience pickers;
   - distinction between employee record audience and actual logged-in management recipients;
   - no fake read receipts for employees without accounts;
   - publish/archive/restore/remind through existing governance;
   - read evidence only for actual users.
5. Notifications:
   - management tasks and real links;
   - retry with existing delivery evidence;
   - do not expose payroll amounts in notification text;
   - permission recheck on link target.
6. Update tests and docs for “no employee account required”.

#### Reason

Talent and communication modules are often the first places where fake self-service assumptions reappear. V2.5 requires employees to remain managed objects across these workflows.

#### Risk

- Performance/payroll mapping can accidentally consume unpublished results.
- Candidate conversion can create duplicate employees or accounts.
- Notice audiences can leak content to the wrong users.
- Notification retries can duplicate delivery if idempotency is bypassed.

#### Verification

- Backend:
  - no-account employee participates in performance/training;
  - duplicate candidate conversion is idempotent;
  - no IAM user is auto-created;
  - notice audience excludes unauthorized accounts;
  - read receipt is absent for non-users;
  - notification retry remains idempotent.
- Frontend:
  - selectors and import wizard;
  - empty/no-permission states;
  - no manual IDs.
- Playwright:
  - candidate import → offer → convert → employee appears;
  - performance/training flow with no employee login;
  - notice scope preview and actual visitor visibility;
  - notification link permission recheck.

---

### Step 12: M02/M03/M21 — dashboard, reports, settings, audit and import history

#### Target

- `frontend/src/modules/reporting/pages/DashboardPage.vue`
- `frontend/src/modules/reporting/pages/ReportsPage.vue`
- `frontend/src/modules/reporting/components/{DashboardSections,MetricCard,ReportCatalog,ReportRunner,ExportPanel}.vue`
- `frontend/src/modules/platform/pages/{SystemSettingsPage,SystemAuditPage,NotificationsPage}.vue`
- `frontend/src/modules/platform/components/{SettingsCompanyTab,SettingsDictionaryTab,SettingsCalendarTab,SettingsFileTab,SettingsParameterTab}.vue`
- `backend/app/Modules/Reporting/**`
- `backend/app/Modules/Platform/**`
- `backend/app/Modules/IAM/Http/Controllers/AuditQueryController.php`
- OpenAPI/action manifest.

#### Current Behavior

- Dashboard and reports contain raw date/select controls.
- Some reporting and settings screens still consume self or personal projections.
- System audit has no unified import history.
- Settings file tab accepts employment IDs.
- Reports do not consistently expose authorization scope or as-of semantics.

#### Change

1. Dashboard:
   - real scope-filtered metrics and charts;
   - card drilldowns to employee/contract/attendance/report filters;
   - no sample numbers or zero-filling when a metric is unavailable;
   - refresh after import/movement/closure/payroll publication.
2. Reports:
   - employee/department pickers and business-date range;
   - report catalog and available reasons;
   - authorized field selection and export records;
   - as-of historical organization semantics;
   - async export status and reauthorization.
3. Settings:
   - company profile, timezone, currency, dictionaries, calendar and parameters;
   - employee/document references use pickers;
   - no tenant switcher.
4. Audit and import history:
   - filter by actor/module/object/date/result;
   - import jobs with status, actor, counts, error file and retry;
   - audit redaction and request ID;
   - object links only when authorized.
5. Update page state handling to shared primitives.

#### Reason

V2.5 needs a management operating console, not a collection of self dashboards. Import history and audit must expose real success/failure evidence and not just a file-upload event.

#### Risk

- Aggregates can leak data if row/field scope is applied after totals.
- Historical reports can be wrong if they use current assignments instead of as-of.
- Import history can expose sensitive source files.
- Settings changes can affect all business dates and payroll calculations.

#### Verification

- Backend tests for dashboard/report scope, as-of consistency, export reauthorization, audit redaction and import history authorization.
- Frontend tests for filters, empty/partial/error states, chart cleanup and export actions.
- Playwright:
  - import employee, verify dashboard headcount and report count;
  - move employee and verify historical report unchanged;
  - open import history, download error file as authorized and denied as unauthorized;
  - verify no sample metric appears in an empty database.
- `pnpm gate:all` relevant stages.

---

### Step 13: Disposition every candidate, run real browser/E2E and produce GO/NO-GO

#### Target

- `docs/v2.5-remediation/2026-11-29-06-08-12-disposition.md` (or approved dated filename)
- `docs/implementation/v25/21-final-acceptance.md`
- `docs/implementation/v25/evidence-index.md`
- `package.json`
- `frontend/playwright.real.config.ts`
- `frontend/tests/e2e/real/**`
- `backend/tests/**`
- Module sign-off docs under `docs/implementation/v25/Mxx/`.

#### Current Behavior

- 1081 + 162 candidates have no V2.5 disposition.
- `pnpm gate:all` only collects Playwright tests; it does not execute them.
- V2.4 final acceptance remains `NO-GO`.
- No V2.5 module sign-off or final GO evidence exists.

#### Change

1. For each candidate record:
   - source file:line;
   - route/module;
   - current behavior;
   - disposition: `已修复`, `保留合法例外`, `已退役` or `运行待验证`;
   - replacement component/API;
   - test or E2E id;
   - before/after screenshot;
   - owner and expiry for exceptions.
2. Re-run scans after all source changes and compare counts.
3. Add a real E2E gate:
   - either change the final release command to run `playwright test --config=playwright.real.config.ts` against the isolated real stack;
   - or add `gate:e2e:real` and make the release checklist require it;
   - never call `--list` a browser pass.
4. Execute:
   - E01–E28 from V2.5 05;
   - all module positive/negative flows;
   - import/permission/history/cross-module flows;
   - empty/error/forbidden/partial states;
   - 37 routes and active overlays at four widths, zoom, keyboard and reduced motion.
5. Record failures as `FAIL` and unexecuted checks as `BLOCKED`.
6. Produce final module sign-off and system GO/NO-GO.
7. If a spec conflict is found:
   - do not silently change requirements;
   - add a Plan Adjustment with evidence and wait for approval.

#### Reason

A code-complete UI without real browser, database and negative evidence cannot prove V2.5. The final step is where fake green gates and unverified routes get eliminated.

#### Risk

- Real stack may not have enough synthetic data for all modules.
- Browser tests can be flaky without deterministic clocks/data.
- The existing V2.4 gate can pass while V2.5 acceptance fails.
- Some candidates may genuinely be legitimate exceptions and require owner approval.
- Final GO may remain blocked if a real environment or backup is unavailable.

#### Verification

- `pnpm gate:all` passes.
- `cd frontend && pnpm exec playwright test --config=playwright.real.config.ts` passes against the exact HEAD image.
- Two database environments pass: clean install and upgraded V2.4.
- 37/37 routes have disposition and browser evidence.
- 1081/1081 and 162/162 candidates have disposition.
- Every module has a sign-off record.
- Final result is either `GO` with complete evidence or `NO-GO` with explicit `FAIL/BLOCKED/NOT RUN` items.

---

## 4. Changed Files Tracking

This table must be updated immediately whenever a file is added, modified or deleted. Plan-only file creation is recorded here; no project source file has been changed yet.

| File | Action | Reason |
|------|--------|--------|
| `docs/superpowers/plans/2026-11-28-v2-5-remediation-implementation-plan.md` | Add | Formal V2.5 execution plan created from the approved Mini Plan; no application source changes. |

### Planned natural file groups

| Area | Expected files | Action |
|---|---|---|
| Baseline evidence | `docs/implementation/v25/00-baseline.md`, `docs/plans/v25/00-baseline.md` | Add |
| Governance | `AGENTS.md`, `docs/adr/0040-*`, `docs/02-permissions.md`, `docs/03-data-model.md`, `docs/09-test-acceptance.md` | Modify/Add |
| Router/model | `frontend/src/router/registry.ts`, `frontend/src/shared/navigation/pageModel.ts` | Modify |
| Theme/shell | `frontend/src/styles/main.css`, `frontend/src/main.ts`, `frontend/src/layouts/AppShell.vue`, `frontend/src/shared/theme/*` | Modify/Add |
| Shared UI | `frontend/src/shared/ui/*`, `frontend/src/components/DataTable.vue` | Modify/Add |
| Pickers | `frontend/src/shared/ui/pickers/*`, `frontend/src/api/*` | Add/Modify |
| Import platform | `backend/app/Modules/Platform/Imports/*`, migration, domain handlers | Add |
| People | `frontend/src/modules/people/**`, `backend/app/Modules/People/**`, `Organization/**`, `Lifecycle/**` | Modify |
| Time | `frontend/src/modules/time/**`, `backend/app/Modules/Time/**` | Modify |
| Payroll | `frontend/src/modules/payroll/**`, `backend/app/Modules/Payroll/**` | Modify |
| Talent/Engagement | `frontend/src/modules/talent/**`, `frontend/src/modules/reporting/**`, `backend/app/Modules/Talent/**`, `Engagement/**` | Modify |
| Reporting/Platform | `frontend/src/modules/reporting/**`, `frontend/src/modules/platform/**`, `backend/app/Modules/Reporting/**`, `Platform/**` | Modify |
| Contract/generated | `backend/routes/api.php`, `docs/openapi/openapi.yaml`, generated artifacts | Modify |
| Tests | `backend/tests/**`, `frontend/tests/unit/**`, `frontend/tests/e2e/real/**` | Add/Modify |
| Gates | `package.json`, `frontend/playwright.real.config.ts` | Modify |

---

### Step 4 Completed

Modified:
- `frontend/src/shared/ui/FormDrawer.vue`
- `frontend/src/shared/ui/FormDialog.vue`
- `frontend/src/shared/ui/PageShell.vue`
- `frontend/src/shared/ui/BusinessForm.vue` (Add)
- `frontend/src/shared/ui/SearchPanel.vue` (Add)
- `frontend/src/components/DataTable.vue`
- `frontend/tests/unit/sharedUiPrimitives.spec.ts` (Add)
- `frontend/tests/unit/dataTableContract.spec.ts` (Add)
- `docs/evidence/v25/step4/**` (Add)

Changes:
- Implemented the V2.5 overlay lifecycle with sizes, fixed regions, scrollable body, busy lock,
  dirty-close request, field/server errors and backwards-compatible confirm.
- Expanded PageShell to a shared loading/empty/error/forbidden/partial contract.
- Added BusinessForm and SearchPanel shared primitives with tokenized layouts.
- Replaced DataTable internals with ElTable/ElTableColumn/ElPagination while preserving the frozen
  slots, row semantics, accessible caption and pagination emits; added safe object display,
  loading/error/empty states and sort events.

Verification:
- RED: 5 failed / 10 primitive tests before implementation.
- Shared primitives: 14/14 PASS.
- DataTable contract: 5/5 PASS.
- Affected consumers: 7 files / 76 tests PASS.
- Typecheck, lint, production build PASS.
- AST audit parses 214 SFCs; remaining page-owned violations are explicit and deferred.

Deferred:
- Browser geometry/focus/zoom evidence → Step 13.
- Full unit and full gate matrix → run before final sign-off; any failure reported, not hidden.

### Step 5 Completed

Modified:
- `frontend/src/shared/ui/pickers/EmployeePicker.vue` (Add)
- `frontend/src/shared/ui/pickers/DepartmentPicker.vue` (Add)
- `frontend/src/shared/ui/pickers/PositionPicker.vue` (Add)
- `frontend/src/shared/ui/pickers/ContractPicker.vue` (Add)
- `frontend/src/shared/ui/pickers/SalarySchemePicker.vue` (Add)
- `frontend/src/shared/ui/pickers/lookups.ts` (Add)
- `frontend/src/modules/people/{contracts,departments,employees,lifecycle,positions}/**` forms
- `frontend/src/modules/time/{attendance,leave,travel}/**` subject/filter surfaces
- `frontend/src/modules/payroll/components/PayrollConfigPanel.vue`
- `frontend/src/modules/platform/components/SettingsFileTab.vue`
- `frontend/tests/unit/objectPickers.spec.ts` (Add)
- `frontend/tests/unit/payrollReferencePickers.spec.ts` (Add)
- affected form tests and `frontend/tests/e2e/real/settings-workspace.spec.ts`
- `backend/app/Modules/{Lifecycle,Organization,People,Time}/**` reference read/validation paths
- `backend/tests/Feature/**` reference negative/positive tests
- `docs/openapi/openapi.yaml`, `frontend/src/generated/api.ts`
- `scripts/audit_ui_primitives.mjs`, `scripts/tests/audit_ui_primitives.test.mjs`
- `docs/evidence/v25/step5/**` (Add)

Changes:
- Added the five shared object pickers and a single lookup boundary. Pickers use real IDs,
  display names/business numbers, leading-zero employee numbers, server pagination, debounce
  cancellation, cross-page multi-select and explicit loading/empty/error/forbidden states.
- Replaced typed foreign keys across onboarding, departments, positions, contracts, movement,
  attendance, leave on-behalf, payroll compensation, travel filters and settings file navigation.
- Added server reference failures for missing/out-of-scope/disabled references, employee-contract
  mismatch, retired schemes, and inactive/archived scheduling subjects.
- Added the OpenAPI employee `status` filter and regenerated types.

Verification:
- Picker tests: 17/17 PASS.
- Focused frontend suites: 14 files / 140 tests PASS.
- Full backend suite: 1,653 tests / 61,017 assertions PASS.
- Focused backend suites: 103 tests / 642 PASS.
- Typecheck, lint, Pint, PHPStan, build, OpenAPI, actions, page-model, route-coverage,
  frontend-module and audit-fixture checks PASS.
- UI audit: shared primitives clean; 1,737 page-scoped baseline violations remain owned by
  later module migration.

Failures / blocked:
- Full frontend unit suite: 17 failures / 720 across 8 files. They reproduce with Step 4 shared
  primitive changes stashed, so they are recorded as pre-existing module failures, not Step 5 PASS.
- Live Playwright picker interaction is BLOCKED to the Step 13 real browser pass; only collection
  was executed.

### Step 6 Completed

Modified:
- `backend/database/migrations/2026_11_29_000100_create_v25_import_platform.php` (Add)
- `backend/app/Modules/Platform/Contracts/{ImportDomainHandler,ImportContext,ImportHandlerRegistrar,ImportAuthorization,ImportRowException}.php` (Add)
- `backend/app/Modules/Platform/Contracts/Concerns/ValidatesImportRows.php` (Add)
- `backend/app/Modules/Platform/Imports/**` (Add)
- `backend/app/Modules/People/Imports/{EmployeeImportHandler,ContractImportHandler}.php` (Add)
- `backend/app/Modules/Organization/Imports/{DepartmentImportHandler,PositionImportHandler}.php` (Add)
- `backend/app/Modules/Time/Imports/{PunchImportHandler,LeaveOpeningImportHandler}.php` (Add)
- `backend/app/Modules/Payroll/Imports/{CompensationImportHandler,BenefitImportHandler}.php` (Add)
- `backend/app/Modules/Talent/Imports/CandidateImportHandler.php` (Add)
- `backend/app/Modules/IAM/Services/ImportAuthorizationAdapter.php` (Add)
- domain service providers, `PlatformServiceProvider`, `IamServiceProvider`, `ModuleBoundaryScanner`
- `backend/app/Modules/Platform/Http/Middleware/IdempotentCommand.php`
- `backend/routes/api.php`, `docs/openapi/openapi.yaml`, `backend/tests/Authorization/endpoint_matrix.php`
- `backend/tests/Feature/Imports/**` (Add), `backend/tests/Support/PeopleTestCase.php`
- `backend/tests/Contract/OpenApiSchemaContractTest.php`
- `frontend/src/shared/ui/ImportWizard.vue` (Add)
- `frontend/src/modules/platform/imports/**` (Add), `frontend/src/modules/platform/api/importHistory.ts` (Add)
- `frontend/src/modules/people/employees/components/EmployeeImportDrawer.vue`
- `frontend/src/modules/people/employees/pages/EmployeeListPage.vue`
- `frontend/src/modules/people/employees/listActionsApi.ts`
- `frontend/src/modules/platform/pages/SystemAuditPage.vue`
- `frontend/src/components/DataTable.vue`, `frontend/src/shared/ui/{FormDialog,FormDrawer}.vue`
- `frontend/src/router/registry.ts`, `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`
- `docs/generated/{action-input.json,page-actions.json}`, `frontend/src/generated/{api.ts,pageActions.ts}`
- `backend/app/Modules/IAM/Authorization/pageActions.generated.php`
- `docs/audit/2026-11-25-v11-legacy-routes.md`
- `frontend/tests/unit/{importWizard,employeeImportExportActions,NotificationAuditWorkspace,sharedUiPrimitives,...}.spec.ts`
- `docs/evidence/v25/step6/**` (Add)

Changes:
- Added a Platform-owned import job/row spine with versioned schema metadata, a
  `UPLOADED → VALIDATING → INVALID|READY → RUNNING → SUCCEEDED|PARTIAL|FAILED`
  state machine, per-row outcomes, audit evidence and idempotent commands.
- Added backend-owned Chinese template definitions and deterministic XLSX/CSV
  generation, secure parsing limits, and rejection of formulas, macros,
  external links, duplicate/blank/unknown headers.
- Added zero-write previews bound to actor/file/schema/scope/expiry; commit and
  retry require the preview hash, reauthorize, revalidate and execute each row
  through the owning domain service.
- Added nine domain handlers (employee, department, position, contract, punch,
  leave opening, compensation, benefit enrolment, candidate) registered lazily
  so Platform boot does not resolve domain singletons or write business tables.
- Added the import API surface, capability guards, MFA/idempotency posture,
  domain-scoped job history, formula-safe error CSVs and generated contracts.
- Added the shared four-step `ImportWizard`, real employee-list import history
  from `import_jobs`, and a SystemAuditPage import-history panel.
- Retired the legacy employee import batch read path from the UI; no IAM account
  or employment-user link is created by employee import.

Reason:
- Provide one auditable import foundation for first-time migration and daily
  batch records without violating one-writer-per-table or bypassing lifecycle,
  payroll and time commands.

Verification:
- Full backend suite: 1,728 tests / 61,854 assertions PASS.
- Import feature suites: 75 tests PASS; contract suites: 70 tests / 14,106 assertions PASS.
- Full frontend unit suite: 121 files / 731 tests PASS.
- Focused import/wizard/audit UI: 37 tests PASS.
- Typecheck, lint, production build, Pint, PHPStan, architecture and capability audit PASS.
- OpenAPI lint/validate/check, action manifest/actions check and page model PASS.
- Playwright collection: 53 tests / 17 files PASS.
- `pnpm gate:all`: 15 gates PASS, then FAIL at `product:ui-primitives` on the pre-existing
  1,718-failure page baseline. Remaining product gates were run directly: copy, page components,
  route coverage, frontend modules, single-company and E2E collection all PASS.
- Isolated live HTTP/DB run: real login, template, upload, validate, commit
  (2/2 rows SUCCEEDED), history and job read; zero IAM accounts or links created.
  See `docs/evidence/v25/step6/live-import-run.txt`.
- Evidence: `docs/evidence/v25/step6/**`.

Failures / blocked:
- Full real-browser import journey is BLOCKED to the Step 13 browser/visual pass.
  Only spec collection and the isolated live API/DB run were executed here.
- Page-scoped UI primitive baseline remains non-zero from pre-existing screens
  owned by Steps 7–12. The new import surfaces themselves report no violations.

### Step 7 Completed

Modified:
- `backend/app/Modules/IAM/Http/Controllers/WorkspaceController.php`
- `backend/app/Modules/IAM/Http/Controllers/MeController.php`
- `backend/app/Modules/IAM/Authorization/ManagementShortcutCatalog.php` (Add)
- `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`
- `backend/app/Modules/IAM/Authorization/RolePageAssignmentCatalog.php`
- `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`
- `backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php`
- `backend/database/migrations/2026_11_29_000200_retire_employee_self_service.php` (Add)
- `backend/tests/Feature/IAM/{ManagementWorkspaceTest,EmployeeSelfServiceRetirementMigrationTest}.php` (Add)
- `backend/tests/Feature/Authorization/{ManagementWorkspaceProjectionTest,NoActiveEmploymentTest}.php`
- `backend/tests/Unit/Authorization/{ManagementWorkspaceContractTest,CapabilityCatalogTest}.php`
- `backend/tests/Feature/IAM/{RolePagesTest,MePermissionsPageGrantTest}.php`
- `backend/tests/Contract/PagePermissionCoverageTest.php`
- `backend/tests/{Support/EngagementFixture,Support/WorkflowTestHelpers}.php`
- `backend/tests/Feature/Engagement/{NoticeAudienceTest,NotificationDeliveryAndRevocationTest}.php`
- `backend/tests/Feature/Time/TimeWorkflowIntegrationTest.php`
- `frontend/src/views/WorkspaceView.vue`
- `frontend/src/views/ForbiddenView.vue`
- `frontend/src/layouts/AppShell.vue`
- `frontend/src/router/navigation.ts`
- `frontend/src/modules/platform/workbench/{api.ts,MyTasks.vue}` (Move from self-service)
- `frontend/src/modules/platform/self-service/components/MyProfile.vue` (Delete)
- `frontend/src/modules/platform/pages/{AccountSecurityPage,SystemUsersPage}.vue`
- `frontend/src/modules/platform/components/UserCreateDialog.vue`
- `frontend/src/modules/platform/README.md`
- `frontend/src/modules/people/employees/pages/EmployeeListPage.vue`
- `frontend/src/shared/ui/{FormDialog,FormDrawer}.vue`
- `frontend/src/mocks/adapter.ts`, `frontend/src/api/{contracts.ts,generated}`
- `frontend/src/generated/api.ts`
- `frontend/tests/unit/{WorkspaceHome,workspaceCopy,workspaceLinks,selfServiceMerge,systemUsersPage}.spec.ts`
- `frontend/tests/e2e/{smoke.spec.ts,real/self-service.spec.ts,real/role-matrix.spec.ts}`
- `docs/openapi/openapi.yaml`, `docs/02-permissions.md`
- `docs/evidence/v25/step7/**` (Add)

Changes:
- Replaced the personal self-service `/v1/me/workspace` projection with a management workbench:
  account identity, business date, capability-filtered shortcuts, authorized notices and freshness.
  It requires no employment link and returns no personal profile, attendance, balances, requests or
  payslips. Shortcut advertisements are tied to a registered page whose required capability matches
  exactly; notices are only composed with `engagement.notice.read`.
- Made `EMPLOYEE` account-only in the code-owned role template (`iam.session.manage` only) and
  limited its page assignment to `/workspace` and `/account`.
- Added the forward-only retirement migration. It expires obsolete SELF business grants, replays
  every surviving binding and role into the next auth generation, preserves users, employments,
  role history and audit rows, reduces EMPLOYEE role pages and never upgrades SELF to COMPANY.
  Replaying the migration is idempotent.
- Fixed `/v1/me` to project only the current auth generation's effective roles, removing duplicated
  historical role names while retaining the history rows.
- Rewrote the workspace UI as `管理工作台` with account/actor card, real management shortcuts,
  assignee-scoped workflow tasks, management notices and an honest “未关联员工业务档案” state.
  Personal payslips, attendance, balances, requests and training shortcuts were removed.
- Clarified account-security copy, replaced the create-user employment-ID field with the shared
  `EmployeePicker`, converted new workplace controls to Element Plus/shared overlays, and updated
  the demo/mock employee identities to account-only.
- Kept self-only leave/attendance/overtime/travel and payslip routes capability-guarded and
  unissued by any role template. Their retirement remains with the owning Steps 9/10 management
  replacements, as the plan permits; no route was removed before a replacement existed.

Reason:
- Remove the remaining self-service product assumption without deleting accounts or history and
  without silently granting management authority to employee-only accounts.

Verification:
- Full backend suite: 1,739 tests / 61,755 assertions PASS.
- Full frontend unit suite: 121 files / 732 tests PASS.
- Typecheck, lint, HTTP production build, Pint, PHPStan, architecture and capability audit PASS.
- OpenAPI lint/check, action manifest, page model and Playwright collection PASS.
- `pnpm gate:all`: see `docs/evidence/v25/step7/gate-all.log`; all gates before
  `product:ui-primitives` PASS, and that gate remains FAIL on the recorded pre-existing page
  baseline (1,700 failures). Step 7-owned surfaces have **0** UI-primitive failures.
- Isolated real HTTP/DB proof in `docs/evidence/v25/step7/live-role-separation.txt`:
  no-employment HR logs in, loads a 17-shortcut management workspace with no personal keys and
  lists authorized employees; employee-only account loads workspace/account but receives 403
  `CAPABILITY_DENIED` on employee directory, users, payroll runs and leave balances; self role
  escalation is 403; administrator role revocation invalidates the old session (401); user and
  employment counts are retained.
- Real browser M01 journey PASS in `docs/evidence/v25/step7/real-playwright-m01.txt`;
  mock employee-only journey PASS with no management portal or self payslip entry.

Failures / blocked:
- Repo-wide UI primitive audit remains FAIL at 1,700 pre-existing failures outside the Step 7
  surfaces (145 files). This is not claimed as a Step 7 PASS.
- Full 37-route visual, 200% zoom, keyboard and reduced-motion acceptance remains BLOCKED to
  Step 13.
- Clean/upgraded Docker rebuild and full browser evidence remain for the final evidence pass.

### Step 8 Completed

Modified:
- `backend/app/Modules/Lifecycle/Domain/LifecycleValidator.php`
- `backend/app/Modules/Lifecycle/EffectHandlers/OnboardingEffectHandler.php`
- `backend/app/Modules/Organization/Contracts/OrganizationDirectory.php`
- `backend/app/Modules/Organization/Services/OrganizationDirectoryService.php`
- `backend/app/Modules/Payroll/Services/SnapshotService.php`
- `backend/app/Modules/People/Http/Controllers/{EmployeeController,EmploymentContractController}.php`
- `backend/app/Modules/People/Http/Requests/CreateEmployeeRequest.php`
- `backend/app/Modules/People/Imports/{EmployeeImportHandler,ContractImportHandler}.php`
- `backend/app/Modules/People/Services/EmploymentContractService.php`
- `backend/tests/Contract/PeopleDirectoryFrozenSignatureTest.php`
- `backend/tests/Feature/Imports/{ImportPlatformTest,ContractImportHandlerTest}.php`
- `backend/tests/Feature/Lifecycle/OnboardingEffectTest.php`
- `backend/tests/Feature/Payroll/PayrollCompensationPendingTest.php` (Add)
- `backend/tests/Feature/People/{CreateEmployeeCommandTest,EmploymentContractApiTest}.php`
- `docs/openapi/openapi.yaml`, `frontend/src/generated/api.ts`
- `frontend/src/shared/ui/BusinessDatePicker.vue` (Add)
- `frontend/src/modules/people/employees/{api.ts,components/**,pages/EmployeeDetailPage.vue}`
- `frontend/src/modules/people/departments/{components/**,pages/DepartmentWorkspacePage.vue}`
- `frontend/src/modules/people/positions/{components/**,pages/PositionWorkspacePage.vue}`
- `frontend/src/modules/people/lifecycle/{api.ts,components/MovementFormDrawer.vue,pages/**}`
- `frontend/src/modules/people/contracts/{components/**,pages/**}`
- `frontend/src/modules/people/components/**` (Delete: unreachable legacy PeopleWorkspace shell and its private children)
- `frontend/tests/unit/{EmployeeListPage,EmployeeDetailPage,EmployeeProfileSection,EmployeeFilter,DepartmentWorkspace,PositionWorkspace,positionRequirementsPanel,positionGradesPanel,ContractWorkspace,contractLedgerFilter,MovementWorkspace,movementDetail}.spec.ts`
- `frontend/tests/e2e/real/{employee-records,contract-workspace,movement-workspace}.spec.ts`
- `docs/evidence/v25/step8/**` (Add)

Changes:
- Onboarding and employee import now accept an explicit compensation-pending state: the salary and
  currency keys are omitted together, no zero-salary compensation row is created, and the effect
  result records `compensation_status=PENDING`.
- Payroll snapshots report `COMPENSATION_PENDING` and block calculation only when neither
  contractual terms salary nor effective execution compensation exists. V2.4 terms-salary fallback,
  published snapshots, rule versions and history are preserved.
- Employee import resolves department and position codes through the Organization read contract;
  unknown/metadata-mismatched positions are row errors, preview remains zero-write, commit keeps
  leading-zero employee numbers (`0007`), and no IAM user or employment link is created.
- Onboarding/transfer reference validation now rejects positions that belong to another department
  or are not active on the effective date, using one shared validator rule.
- The employment contract service now owns the subject/date invariant: a new contract must start
  inside a live employment window; missing and archived subjects are 404. Import maps the owning
  service validation back to stable row errors instead of bypassing the gate.
- Converted the live M04–M08 forms, tables, pickers and overlays to Element Plus plus the shared
  `BusinessForm`, `FormDrawer`, `FormDialog`, `BusinessDatePicker` and table contract. Foreign keys
  use explicit object pickers; contract creation no longer silently defaults to the first employee.
- Removed the unreachable legacy `PeopleWorkspace` shell rather than restyling dead code; all eight
  People routes resolve to the current module workspaces.
- Updated OpenAPI for optional onboarding compensation and regenerated the frontend client.
- Real E2E now drives the actual Element Plus controls, keeps one login per file to respect the
  production throttle, and proves employee records, contract workspace and movement draft/detail
  against an isolated real backend.

Reason:
- M04–M08 are the master-data source for attendance and payroll; partial employees, arbitrary IDs,
  invented zero salaries and contracts outside an employment would corrupt every downstream module.

Verification:
- Full backend suite: 1,748 tests / 61,805 assertions PASS.
- Full frontend unit suite: 123 files / 738 tests PASS.
- Typecheck, ESLint (`--max-warnings=0`), HTTP production build, Pint, PHPStan, architecture and
  capability audit PASS.
- OpenAPI lint/check, action manifest, page model, Playwright collection PASS.
- Step 8-owned UI primitive failures: **0**. Repository-wide audit remains FAIL at 1,211
  pre-existing failures outside these surfaces.
- Isolated real stack (`v25-step8-live.sqlite`, API `127.0.0.1:8002`): employee records, contract
  workspace and movement create/detail journeys PASS (5 passed, 2 skipped for absent optional
  seeded contract rows). Evidence: `docs/evidence/v25/step8/real-playwright-m04-m08.txt`.

Failures / blocked:
- Full 37-route visual, 200% zoom, keyboard and reduced-motion acceptance remains BLOCKED to Step 13.
- Clean/upgraded Docker rebuild and whole-product evidence remain for the Step 13 final pass.
- The repo-wide UI primitive gate remains FAIL on pre-existing surfaces owned by later steps; this is
  not claimed as a Step 8 PASS.

### Step 9 Completed

Modified:
- `backend/app/Modules/Time/Http/TimeRequestScope.php`
- `backend/app/Modules/Time/Http/Controllers/{AttendanceController,LeaveController,LeaveOnBehalfController,OvertimeController,OvertimeRequestController,TravelController}.php`
- `backend/app/Modules/IAM/Authorization/{CapabilityCatalog,RoleTemplateCatalog,pageActions.generated}.php`
- `backend/app/Modules/Time/Console/SeedLeaveTypesCommand.php`
- `backend/routes/api.php`
- `backend/tests/Feature/Time/{LeavePolicyAndOnBehalfTest,OvertimeRequestTest,TimeFactVersionTest,TravelAttendanceLinkTest,TravelPolicyExpenseTest,TravelRequestFilterTest,TravelRequestTest}.php`
- `docs/openapi/openapi.yaml`, `frontend/src/generated/api.ts`
- `docs/generated/page-actions.json`, `frontend/src/generated/pageActions.ts`
- `frontend/src/modules/time/attendance/**`, `frontend/src/modules/time/leave/**`, `frontend/src/modules/time/overtime/**`, `frontend/src/modules/time/travel/**`
- `frontend/src/modules/time/overtime/pages/OvertimeTravelWorkspacePage.vue` (Delete: unreachable duplicate page)
- `frontend/tests/unit/{AttendanceWorkspace,LeaveWorkspace,OvertimeWorkspaceTabs,TravelWorkspace,OvertimeTravelWorkspace,attendancePunchesTab,attendanceShiftAdmin,attendanceWorkspaceTabs,leaveWorkspaceTabs}.spec.ts`
- `frontend/tests/e2e/real/time-managed-subjects.spec.ts` (Add)
- `docs/evidence/v25/step9/**` (Add)

Changes:
- Added `TimeRequestScope::subjectEmployment()`. SELF resolves its own live employment; a management
  actor must supply an explicit `employment_id` and receives a stable `SUBJECT_REQUIRED` validation
  error rather than silently reading or writing the actor's own employment. Explicit cross-scope
  subjects return 404.
- Attendance month/correction, leave balances/preview/ledger/request/on-behalf, overtime
  request/list/time-off/settlements and travel list/create now use the explicit or record-derived
  subject. Travel change/cancel derive the subject from the persisted trip record; travel read
  requires an explicit subject or an explicit team/approval view.
- Management on-behalf leave permits selecting the actor's own employment as subject while keeping
  the independent workflow and anti-self-approval policy. The route/command anchor was corrected
  from MANAGED to COMPANY to match the capability catalog and HR role grants.
- Fixed the leave-type seed to write an explicit PAID payroll treatment, so seeded reference
  policies no longer fail submission with `LEAVE_PAYROLL_TREATMENT_UNRESOLVED`.
- Replaced Time raw controls/overlays/tables with Element Plus, `BusinessForm`, `FormDrawer`,
  `FormDialog`, `BusinessDatePicker`, `EmployeePicker`, `DepartmentPicker` and `DataTable`. No manual
  employment-ID text entry remains on the four management workspaces.
- Management summary views are the defaults for attendance, leave, overtime and travel; self-only
  tabs/defaults and “我的” management labels were removed while historical SELF reads remain
  available to genuinely self-scoped actors.
- Subject changes clear stale balances, previews, conflicts, requests and settlements before the
  next server read. PAY/TIMEOFF exclusivity, policy snapshots, frozen periods and idempotency are
  unchanged.
- Deleted the unreachable `OvertimeTravelWorkspacePage.vue` duplicate instead of maintaining a
  second, divergent page; its still-relevant component tests were retained.
- OpenAPI documents explicit management subjects and derived travel change/cancel subjects; the
  generated client and page/action manifests were regenerated.

Reason:
- Time facts feed payroll, leave balances and attendance closure. Renaming UI labels without moving
  the subject boundary would leave management actions silently targeting the signed-in employee and
  corrupt payroll inputs.

Verification:
- Full backend suite: 1,750 tests / 61,858 assertions PASS.
- Full frontend unit suite: 123 files / 734 tests PASS.
- Typecheck, ESLint (`--max-warnings=0`), HTTP production build, Pint, PHPStan, architecture and
  capability audit PASS.
- OpenAPI lint/check, action manifest, page model and `git diff --check` PASS.
- Step 9-owned Time UI primitive failures: **0**. Repository-wide audit remains FAIL at 697
  pre-existing failures outside the Time surfaces.
- Isolated real stack (`v25-step8-live.sqlite`, API `127.0.0.1:8002`, frontend `127.0.0.1:5174`):
  real M09–M12 management-subject journey PASS (1/1). It proves missing subjects are 422 on all four
  management APIs, explicit subjects are 200, cross-scope is 404, real leave registration for another
  employee creates one case and replays idempotently, and all four pages expose explicit employee
  pickers with no self-only tabs or manual employment-ID fields.

Failures / blocked:
- Full 37-route visual, 200% zoom, keyboard and reduced-motion acceptance remains BLOCKED to Step 13.
- Clean/upgraded Docker rebuild and whole-product evidence remain for the Step 13 final pass.
- The repo-wide UI primitive gate remains FAIL on pre-existing surfaces owned by later steps; this is
  not claimed as a Step 9 PASS.

### Step 10 Completed

Modified:
- `backend/app/Modules/Payroll/Http/Controllers/{PayrollPayslipController,BenefitReferenceController}.php`
- `backend/app/Modules/Payroll/Services/ManagementPayslipService.php` (Add)
- `backend/routes/api.php`, `docs/openapi/openapi.yaml`, `frontend/src/generated/api.ts`
- `backend/app/Modules/IAM/Console/Commands/SeedDemoCommand.php`
- `backend/tests/Feature/Payroll/{ManagementPayslipTest,CompensationContractPickerTest,BenefitReferencePickerTest}.php` (Add)
- `backend/tests/Authorization/endpoint_matrix.php`, `backend/tests/Contract/ActionManifestParityTest.php`, `backend/tests/Unit/IAM/IamCommandsTest.php`
- `docs/audit/{2026-11-25-v11-legacy-routes.md,2026-11-26-v2-action-gaps.json}`
- `frontend/src/modules/payroll/**`, `frontend/src/modules/platform/{api/settings.ts,components/StatutoryParametersPanel.vue,pages/BenefitsPage.vue}`
- `frontend/src/router/registry.ts`, generated page-action artifacts
- `frontend/tests/unit/{managementPayslips,PayrollWorkspaceTabs,BenefitsWorkspace}.spec.ts`
- `frontend/tests/e2e/real/{payroll-workspace,payroll-benefits-management}.spec.ts`
- `docs/evidence/v25/step10/**` (Add)

Changes:
- Added a distinct, run-anchored management payslip list/detail/export surface. The old SELF payslip
  routes remain untouched. Access requires the payroll payslip/export capability and membership of
  the run; non-members receive no rows and detail requests are indistinguishable from not found.
- Management payslips apply the P3 field projection per row. Hidden amount keys remain absent in
  API responses and render/export as “已按字段权限隐藏” / `HIDDEN`, never as zero.
- `PayrollPayslipsPanel` is now a management list filtered by explicit employee, published run and
  period, with detail and CSV export. It does not default to the caller’s own payslip.
- Compensation uses EmployeePicker → ContractPicker → SalarySchemePicker. Contracts are required
  when contract read is authorized; the server enforces contract ownership/effective range and
  rejects retired schemes.
- Payroll batches, run tables, action bar, rule editor, run detail and payslip drawer now use
  Element Plus and the shared table/form/overlay/date primitives; no manual internal IDs remain.
- Benefits enrollment and transaction editors use employee, plan and enrollment pickers. Added
  field-projected benefit reference endpoints for those authorized lookups.
- Added separate synthetic demo approver and publisher identities so review, approval and publication
  can exercise the real separation-of-duties rules instead of weakening them.
- Updated OpenAPI, generated client, page model, action manifest and legacy route ledger; removed
  the now-resolved `payroll.payslip.read` capability gap.

Reason:
- Payroll is the highest-risk historical domain. A management payslip surface must not widen the SELF
  route or expose amounts outside the caller's run membership and field profile, and later master-data
  changes must never alter published payroll facts.

Verification:
- Full backend suite: 1,760 tests / 61,611 assertions PASS.
- Full frontend unit suite: 124 files / 738 tests PASS.
- Typecheck, ESLint (`--max-warnings=0`), HTTP production build, Pint, PHPStan, architecture and
  capability audit PASS.
- OpenAPI lint/check, action manifest, page model and `git diff --check` PASS.
- Step 10-owned payroll/benefits UI primitive failures: **0**. Repository-wide audit remains FAIL at
  633 pre-existing failures outside these surfaces.
- Isolated real stack (`v25-step10-live.sqlite`, API `127.0.0.1:8002`, production preview
  `127.0.0.1:5174`): real M13–M14 journey PASS (2/2). A synthetic run was prepared by
  `demo.payroll`, reviewed by `demo.admin`, approved by `demo.payroll.approver`, and published by
  `demo.payroll.publisher`; final state PUBLISHED with four published payslips. Changing employee
  compensation afterwards left published gross/net/input hash unchanged.

Failures / blocked:
- Full 37-route visual, 200% zoom, keyboard and reduced-motion acceptance remains BLOCKED to Step 13.
- Clean/upgraded Docker rebuild and whole-product evidence remain for the Step 13 final pass.
- The repo-wide UI primitive gate remains FAIL on pre-existing surfaces owned by later steps; this is
  not claimed as a Step 10 PASS.

### Step 11 Completed

Modified:
- `backend/app/Modules/Engagement/Services/{NoticeAudienceService,NoticeService}.php`
- `backend/tests/Feature/Engagement/{V25ManagedAudienceTest,V25NotificationLinkAndRetryTest}.php` (Add)
- `backend/tests/Feature/Talent/V25TalentManagedSubjectTest.php` (Add)
- `backend/tests/Feature/Talent/OfferOnboardingSinglePathTest.php`
- `docs/openapi/openapi.yaml`, generated API client
- `frontend/src/modules/talent/performance/**`, `frontend/src/modules/talent/recruiting/**`,
  `frontend/src/modules/talent/training/**`
- `frontend/src/modules/reporting/{pages/NoticesPage.vue,components/NoticeComposer.vue,components/NoticeDetailDrawer.vue,components/noticeApi.ts}`
- `frontend/src/modules/platform/pages/NotificationsPage.vue`
- Talent/engagement unit tests and real recruitment E2E
- `docs/evidence/v25/step11/**` (Add)

Changes:
- Candidate import moved from a page-local textarea call to the versioned shared ImportWizard
  restricted to the `candidates` domain handler. Preview remains zero-write; commit revalidates and
  delegates to `RecruitmentFunnelService`.
- Requisition department/position/owner inputs and candidate conversion now use object pickers and
  business date controls. No manual foreign-key entry remains.
- Performance/training employee references use EmployeePicker. Employees without an IAM account can
  participate in reviews, training enrollment/completion and training-history reads; no account is
  auto-created.
- Unpublished performance reviews cannot produce payroll bonus mappings. Published snapshots remain
  append-only.
- Notice audience preview now reports `employmentCount`, `linkedEmployeeCount` and
  `hasAccountLinkedEmployees`, distinguishing employee records from actual account recipients.
  No-account employees receive no inbox notification or acknowledgement receipt.
- Notification payloads remain IDs only, never payroll amounts. Revoked/expired notice and payslip
  links invalidate on live recheck; retry of the same event stays idempotent.
- Talent and engagement surfaces use Element Plus/shared form, table, overlay and date primitives
  with existing test IDs and error states preserved.

Verification:
- Step 11 focused frontend suites: 14 files / 89 tests PASS.
- Combined Step 11–12 backend suites: 247 tests / 2,328 assertions PASS.
- Typecheck and ESLint PASS.
- Step 11-owned UI primitive failures: 0; repository-wide audit remains FAIL at 209 outside scope.
- Full real-browser M15–M18 journeys remain BLOCKED to Step 13.

### Step 12 Completed

Modified:
- `frontend/src/modules/reporting/pages/{DashboardPage,ReportsPage}.vue` and reporting components
- `frontend/src/modules/platform/pages/{SystemSettingsPage,SystemAuditPage}.vue` and Settings tabs
- `backend/tests/Feature/Reporting/{V25ManagementScopeTest,V25ReportAuthorizationTest}.php` (Add)
- `frontend/tests/unit/{ReportingWorkspace,V25ImportHistoryAndExport}.spec.ts` and settings tests
- `docs/evidence/v25/step12/**` (Add)

Changes:
- Dashboard/report date, organization, select and text filters use shared pickers and Element Plus
  controls. Metric scope/as-of/availability/reason remain server-owned; unavailable metrics are
  never rendered as measured zero.
- Report export creation remains capability-gated and field-whitelisted; downloads recheck
  authorization and auth version. Import history is requested only with the generic job capability
  plus the domain import capability and shows real status/counts.
- Settings company/dictionary/calendar/parameter surfaces use shared forms, dialogs and date
  controls. Calendar publication, parameter masking, feature-flag audit reasons and employee file
  pickers remain intact; no tenant switcher or fabricated settings were added.

Verification:
- Step 12 focused frontend suites: 9 files / 56 tests PASS.
- Combined Step 11–12 backend suites: 247 tests / 2,328 assertions PASS.
- Typecheck and ESLint PASS.
- Step 12-owned UI primitive failures: 0; repository-wide audit remains FAIL at 209 outside scope.
- Full visual/zoom/keyboard and whole-product browser acceptance remain BLOCKED to Step 13.

## 4A. Actual Changed Files Tracking

This table records the actual Step 1–2 changes, not planned future files. It is updated again
after each implementation step.

| File | Action | Change |
|---|---|---|
| `docs/implementation/v25/00-baseline.md` | Add | Step 1 baseline record: HEAD, package hashes, exact-HEAD images, two isolated stacks, health/migration/row-count evidence. |
| `docs/implementation/v25/00-baseline/**` | Add | Reproducible V2.5 scans, checksums, Compose snapshots, migration logs, health/meta and upgrade-history evidence. |
| `docs/plans/v25/00-baseline.json` | Add | Machine-readable baseline scan summary. |
| `AGENTS.md` | Modify | Added binding V2.5 rules 11–17 for actor/subject, employee/account separation, no self-service portal, Element Plus, import ownership and contract/route atomicity. |
| `docs/adr/0040-v25-management-actor-subject-ui-and-import.md` | Add | Accepted ADR freezing the V2.5 product, actor/subject, employee-account, UI and import decisions. |
| `docs/02-permissions.md` | Modify | Documented management actor/subject semantics, import capability layers and deferral of the EMPLOYEE grant removal to Step 7. |
| `docs/03-data-model.md` | Modify | Documented actor/subject ownership, Platform import job ownership, domain handler boundaries and reference integrity. |
| `docs/09-test-acceptance.md` | Modify | Added V2.5 actor/subject, import, browser/evidence and Step 2 contract gate requirements. |
| `frontend/src/shared/navigation/pageModel.ts` | Modify | Added `PageActorMode` and `PageSubjectMode`, required metadata and public/protected validation. |
| `frontend/src/router/registry.ts` | Modify | Added actor/subject metadata to all 37 entries and renamed the four runtime management menu labels; no route count or API changed. |
| `frontend/tests/unit/pageModel.spec.ts` | Modify | Added actor/subject required, public/protected exclusivity and live-registry classification tests. |
| `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php` | Modify | Added nine additive import capabilities without adding SELF grants. |
| `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php` | Modify | Issued import capabilities to explicit HR/attendance/payroll/recruiter/benefits templates; no new SELF business grant. |
| `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php` | Modify | Added actor/subject metadata to all page resources and management labels to attendance/leave/overtime/travel. |
| `backend/tests/Unit/Authorization/CapabilityCatalogTest.php` | Modify | Updated the frozen catalog count from 171 to 180 for the additive V2.5 import capabilities. |
| `backend/tests/Contract/V25ManagementContractTest.php` | Add | Added Step 2 contract tests for import capabilities, role issuance, page actor/subject semantics and governance artifacts. |
| `docs/superpowers/plans/2026-11-28-v2-5-remediation-implementation-plan.md` | Modify | Recorded the approved Step 2 contract-sequencing adjustment, completed Steps 1–2 and actual changed-file tracking. |
| `backend/app/Modules/Platform/Imports/**` | Add | Platform import job/row spine, secure parser/template writer, state machine, preview and commit services. |
| `backend/app/Modules/Platform/Contracts/Import*.php`, `Contracts/Concerns/ValidatesImportRows.php` | Add | Platform-owned handler/context/authorization/error contracts without importing a business or IAM principal type. |
| `backend/app/Modules/{People,Organization,Time,Payroll,Talent}/Imports/**` | Add | Nine domain handlers that call owning services; no raw cross-domain writes. |
| `backend/app/Modules/IAM/Services/ImportAuthorizationAdapter.php` | Add | IAM adapter enforcing both the generic job capability and the owning domain capability. |
| `backend/database/migrations/2026_11_29_000100_create_v25_import_platform.php` | Add | Forward-only `import_jobs` and `import_rows` schema with row/status indexes. |
| `backend/routes/api.php`, `docs/openapi/openapi.yaml`, endpoint matrix | Modify | Ten import operations with capability, MFA and idempotency contracts, negative-test entries and action labels. |
| `backend/tests/Feature/Imports/**`, `backend/tests/Support/PeopleTestCase.php` | Add/Modify | Platform, security, authorization, history and all nine handler suites using real multipart uploads. |
| `frontend/src/shared/ui/ImportWizard.vue` | Add | Shared template/upload/preview/commit/result/retry wizard with server-only state and dirty-close guard. |
| `frontend/src/modules/platform/imports/**`, `frontend/src/modules/platform/api/importHistory.ts` | Add | Real import client and read-only job history projection. |
| `frontend/src/modules/people/employees/components/EmployeeImportDrawer.vue`, `pages/EmployeeListPage.vue` | Modify | Employee import entry and real `import_jobs` history replace the legacy batch reader. |
| `frontend/src/modules/platform/pages/SystemAuditPage.vue` | Modify | Authorized import-history panel with real counts/status/time and honest forbidden/error states. |
| `frontend/src/components/DataTable.vue`, `frontend/src/shared/ui/{FormDialog,FormDrawer}.vue` | Modify | Restore `rowTestId` row semantics and forward overlay attributes; fixes shared primitive regressions. |
| `frontend/tests/unit/{importWizard,employeeImportExportActions,sharedUiPrimitives}.spec.ts` | Add/Modify | Wizard, import-history, authorization and row-test-id coverage. |
| `docs/evidence/v25/step6/**` | Add | Gate logs, UI audit, live isolated import run and Step 6 summary. |
| `backend/app/Modules/IAM/Authorization/ManagementShortcutCatalog.php` | Add | Maps each management shortcut to one registered page and exactly its required capability; unknown or mismatched destinations are never advertised. |
| `backend/app/Modules/IAM/Http/Controllers/WorkspaceController.php` | Modify | Replaced the personal self-service projection with an employment-independent management workbench; no personal business fields or payslips. |
| `backend/app/Modules/IAM/Http/Controllers/MeController.php` | Modify | Restricts the `/me` role list to the caller’s current auth generation, removing duplicated historical role names. |
| `backend/app/Modules/IAM/Authorization/{RoleTemplateCatalog,RolePageAssignmentCatalog}.php` | Modify | `EMPLOYEE` became account-only (`iam.session.manage`) with only `/workspace` and `/account` pages. |
| `backend/database/migrations/2026_11_29_000200_retire_employee_self_service.php` | Add | Forward-only, idempotent SELF-grant retirement and snapshot replay preserving users, employments, role history and audit rows; no COMPANY escalation. |
| `backend/tests/Feature/IAM/{ManagementWorkspaceTest,EmployeeSelfServiceRetirementMigrationTest}.php`, `backend/tests/Feature/Authorization/ManagementWorkspaceProjectionTest.php`, `backend/tests/Unit/Authorization/ManagementWorkspaceContractTest.php` | Add/Modify | No-employment management workspace, account-only template, migration retention/no-escalation/idempotency and capability/page consistency tests. |
| `frontend/src/views/WorkspaceView.vue` | Modify | Replaced personal workspace with management workbench: authorized shortcuts, tasks, notices, account context and unlinked-employee state. |
| `frontend/src/modules/platform/workbench/{api.ts,MyTasks.vue}` | Move | Task projection moved out of the retired self-service namespace: no personal profile/payslip readers remain. |
| `frontend/src/modules/platform/{components/UserCreateDialog.vue,pages/SystemUsersPage.vue}` | Modify | Account provisioning now uses the shared employee picker and shared FormDialog/FormDrawer; no manual employment-ID entry. |
| `frontend/src/shared/ui/{FormDialog,FormDrawer}.vue` | Modify | Added footer slot support so page-specific confirm actions still use the shared overlay primitives. |
| `frontend/src/modules/platform/pages/AccountSecurityPage.vue`, `frontend/src/layouts/AppShell.vue`, `frontend/src/router/navigation.ts` | Modify | Account/management wording; no self-service portal or “我的工作台” labels. |
| `frontend/tests/e2e/{smoke.spec.ts,real/self-service.spec.ts,real/role-matrix.spec.ts}` | Modify | Employee-only and no-employment browser journeys assert the management workspace, account security and absence of personal widgets. |
| `docs/evidence/v25/step7/**` | Add | Gate log, UI audit, isolated live role-separation run and real browser M01 evidence. |


## 5. Verification Checklist

### 5.1 Main flows

- [ ] No-employment HR logs in, loads management workspace, selects employee, creates leave, views attendance and payroll management.
- [ ] HR selects self as managed subject and submits through the management command; self-approval policy remains enforced.
- [x] Step 6 proves the employee import path with real HTTP/DB: upload+preview leaves business tables unchanged and commit reports exact per-row counts while creating no IAM accounts (2-row isolated run recorded; the 10-row browser variant remains Step 13).
- [ ] Employee appears in downstream contract, attendance, leave, overtime, travel, payroll, training and performance flows.
- [ ] Department/position import resolves parent/child and appears in downstream selectors.
- [ ] Contract import/lifecycle links to the correct employment and version.
- [ ] Attendance import/closure produces day results and payroll facts.
- [ ] Payroll run calculates with V2.4 rules, blocks missing inputs, publishes, and exposes management payslips with field policy.
- [ ] Candidate import → offer → conversion creates one employee and no duplicate/account.
- [ ] Notice audience and notification links are permission-correct.

### 5.2 Related flows

- [ ] Department move preserves historical report and assignment semantics.
- [ ] Employee archive removes from current scheduling but preserves historical reads.
- [ ] Leave cancellation/reversal updates balances and payroll draft inputs.
- [ ] Overtime PAY/TIMEOFF cannot double-count.
- [ ] Travel change/cancel derives subject from the record and preserves expense history.
- [ ] Benefit enrollment/reversal appears in payroll input.
- [ ] Performance result only enters payroll when mapping is enabled.
- [ ] Revoked role immediately blocks API and navigation.
- [ ] Published payroll and historical facts remain unchanged after later master-data edits.
- [ ] Import error file access is scoped and audited.

### 5.3 Boundary cases

- [ ] Duplicate employee number/import file/clicked submit.
- [ ] Employee number `0007` remains a string.
- [ ] Same-name employees remain distinct.
- [ ] Missing/unknown/disabled department, position, contract and scheme.
- [ ] Cross-employee contract or cross-scope employment ID.
- [ ] Employee archived after preview but before commit.
- [ ] Permission revoked between preview and commit.
- [ ] Import file with formulas, macros, external links, duplicate columns, unknown columns, too many rows/columns or oversized compressed content.
- [ ] Attendance closed month rejects ordinary correction.
- [ ] Payroll missing compensation/contract/time input reports blocker rather than zero.
- [ ] Self-approval and cross-scope approval rejected.
- [ ] Empty/loading/error/forbidden/partial states on all 37 routes.
- [ ] 1024/1280/1440/1920 widths, 200% zoom, keyboard, reduced motion and long Chinese content.

### 5.4 Test

- [ ] `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never`
- [ ] `cd backend && ../.tools/php/php.exe vendor/bin/pint --test`
- [ ] `cd backend && ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress`
- [ ] `cd backend && ../.tools/php/php.exe artisan capability:audit`
- [ ] `cd backend && ../.tools/php/php.exe artisan arch:test`
- [ ] `pnpm test:unit`
- [ ] `cd frontend && pnpm exec playwright test --config=playwright.real.config.ts`
- [ ] Module-specific backend/frontend tests listed in Steps 2–13.

### 5.5 Build, lint and typecheck

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `cd frontend && pnpm run build`
- [ ] `node deploy/scripts/openapi-lint.mjs`
- [ ] `pnpm openapi:validate`
- [ ] `pnpm openapi:check`
- [ ] `pnpm actions:check`
- [ ] `node scripts/audit_action_manifest.mjs`
- [ ] `node scripts/audit_ui_primitives.mjs`
- [ ] `node scripts/audit_page_components.mjs`
- [ ] `node scripts/audit_route_coverage.mjs`
- [ ] `node scripts/audit_frontend_modules.mjs`
- [ ] `node scripts/audit_single_company.mjs`
- [ ] `pnpm gate:all`

### 5.6 Acceptance and evidence

- [ ] All 21 module sign-off docs exist.
- [ ] 37/37 routes have a disposition and evidence.
- [ ] 1081 + 162 candidates are dispositioned.
- [ ] Clean install passes E01–E28 relevant checks.
- [ ] Upgraded V2.4 database preserves employees, contracts, time facts and payroll history.
- [ ] Backup/restore/rehearsal evidence exists.
- [ ] Real API, real MySQL/Redis/MinIO, real Element Plus and real Playwright evidence exists.
- [ ] No unexecuted check is reported as PASS.
- [ ] Final decision is recorded as `GO` or `NO-GO`.

---

## 6. Plan Adjustment Protocol

During Coding, if any of the following occurs, stop and update this section before proceeding:

- a discovered file is outside the listed impact boundary;
- a migration must be added rather than modified;
- an existing capability or route cannot express the required behavior;
- a domain service must be changed to support management subject;
- an existing test conflicts with V2.5;
- the clean/upgraded environment cannot be built;
- vendor dependency installation is required;
- a requirement must be changed.

Use this format:

```text
# Plan Adjustment

Original plan:
...

New finding:
...

Why the plan must change:
...

Additional files/scope:
...

Risk:
...

Verification:
...

Waiting for approval.
```

Do not silently expand scope or edit unrelated code.

---

## 7. Execution Log

### Plan Adjustment — Step 2 contract sequencing

**Approval:** user selected “Defer route contracts to owning steps” on 2026-11-28.

**Original plan:** Step 2 defined all OpenAPI operations and negative cases for every new route
before implementation.

**New finding:** the authoritative `OpenApiSchemaContractTest` requires every documented protected
operation to have a registered Laravel route with matching capability middleware. Writing the
future management-payslip, import, on-behalf preview, managed overtime and managed travel
operations in Step 2 therefore fails the contract gate until their handlers exist. Adding
`501` stub routes would either create fake endpoints or expand Step 2 into those implementation
steps.

**Why the plan must change:** Step 2 remains governance, capability/page semantics and the
management label contract. Each future route's OpenAPI operation, capability middleware, negative
test, page/action entry and generated artifact now land atomically in its owning Step 6–10.
`AGENTS.md` rule 16 records the invariant.

**Additional files/scope:** no additional route contract is introduced in Step 2. Deferred
operations are listed below and remain required in their owning steps.

- Step 6: `/v1/imports/*` and owning import handlers;
- Step 7: `EMPLOYEE` business-grant removal and its forward-only binding migration;
- Step 9: leave on-behalf preview, managed overtime and managed travel registration;
- Step 10: management payslip list/detail/print/export.

**Risk:** later steps must not forget the deferred contract-first artifacts. Their module sign-off
and `OpenApiSchemaContractTest`/action-manifest gates will block completion if a route, capability,
negative test or page action is missing.

**Verification:** `V25ManagementContractTest`, the focused contract gate, `capability:audit`,
`arch:test`, OpenAPI lint, action-manifest audit, typecheck and frontend page-model tests are
recorded in `docs/implementation/v25/00-baseline/step2-*.log`.

### Step 1 Completed

Modified:
- `docs/implementation/v25/00-baseline.md`
- `docs/implementation/v25/00-baseline/**`
- `docs/plans/v25/00-baseline.json`

Changes:
- Froze HEAD, package and specification checksums, Docker Compose configuration, reproducible scan
  counts and the one-migration-behind runtime state.
- Built exact-HEAD images and created isolated clean-install and upgraded-V2.4 real stacks with
  separate MySQL, Redis, MinIO, networks and named volumes.
- Proved the clean install has one administrator and zero business demo rows.
- Replayed the final HEAD migration against the synthetic V2.4 database and proved employees,
  payroll runs and payslips remained unchanged.

Reason:
- Every subsequent module and E2E result must bind to one source revision and one known database
  state.

Verification:
- `git rev-parse HEAD` = `980c6de2054bae2a4d172ebb8f2fda3690362af3`
- V2.5 scans: 212 Vue files, 37 routes, 176 reachable files, 1081 + 162 candidates
- both stacks: `/v1/health` ok with db/cache/storage true; `/v1/meta` commit = HEAD
- clean: 101 migrations, 1 user, 0 persons/employments/payroll rows
- upgrade: 101 migrations, 12 employments, 1 payroll run, 12 payslips, all unchanged
- evidence: `docs/implementation/v25/00-baseline.md`

### Step 2 Completed

Modified:
- `AGENTS.md`
- `docs/adr/0040-v25-management-actor-subject-ui-and-import.md`
- `docs/02-permissions.md`
- `docs/03-data-model.md`
- `docs/09-test-acceptance.md`
- `frontend/src/shared/navigation/pageModel.ts`
- `frontend/src/router/registry.ts`
- `frontend/tests/unit/pageModel.spec.ts`
- `backend/app/Modules/IAM/Authorization/CapabilityCatalog.php`
- `backend/app/Modules/IAM/Authorization/PermissionResourceCatalog.php`
- `backend/app/Modules/IAM/Authorization/RoleTemplateCatalog.php`
- `backend/tests/Unit/Authorization/CapabilityCatalogTest.php`
- `backend/tests/Contract/V25ManagementContractTest.php`

Changes:
- Recorded the accepted V2.5 ADR and binding engineering rules for actor/subject separation,
  employee/account separation, Element Plus-only UI, domain-owned import execution and
  contract/route/action atomicity.
- Added nine additive import capabilities: one platform job capability plus eight domain import
  capabilities; candidate and punch imports reuse their existing capabilities.
- Issued the import capabilities to explicit HR, attendance, payroll, recruiter and benefits role
  templates. No new SELF business grant was added.
- Added `actorMode`/`subjectMode` to the page model and all 37 live registry entries. The four
  employee-centric time workspaces are marked `management` / `managed_subject`.
- Renamed the four runtime menu labels to “员工考勤”, “请假管理”, “加班管理” and “出差管理”.
- Added the page permission catalog `actor_mode`/`subject_mode` metadata and management labels.
- Added 5 contract tests and 3 page-model tests covering the frozen V2.5 semantics.

Reason:
- The management actor and managed employee subject, employee account independence, UI library
  choice and import ownership must be frozen before any behavior is changed.

Verification:
- `cd backend && php.exe -d memory_limit=1G vendor/bin/phpunit --filter='CapabilityCatalogTest|RoleTemplate|RolePage|OpenApi|ActionManifestParity|PagePermissionCoverage|V25ManagementContractTest' --colors=never` → PASS, 57 tests, 15,006 assertions
- `php artisan capability:audit` → PASS
- `php artisan arch:test` → PASS (4 pre-existing non-blocking dynamic-table warnings)
- `node deploy/scripts/openapi-lint.mjs` → PASS, 304 paths / 388 operations / 3.1.0
- `node scripts/audit_action_manifest.mjs` → PASS, 37 pages / 142 actions / 9 owned capability gaps
- `node scripts/audit_page_model.mjs` → PASS
- `frontend: pnpm run typecheck` → PASS
- `frontend: vitest` affected suites → PASS, 25 tests (plus later full frontend-unit run 115 files / 677 tests)
- evidence: `docs/implementation/v25/00-baseline/step2-*.log`

### Step 3 Completed

Modified:
- `frontend/src/shared/theme/tokens.css` (Add)
- `frontend/src/shared/theme/element-theme.css` (Add)
- `frontend/src/shared/theme/motion.css` (Add)
- `frontend/src/main.ts`
- `frontend/src/styles/main.css`
- `frontend/src/layouts/AppShell.vue`
- `frontend/src/views/LoginView.vue`
- `frontend/src/shared/ui/PageShell.vue`
- `frontend/src/modules/reporting/pages/DashboardPage.vue`
- `frontend/tests/unit/themeTokens.spec.ts` (Add)
- `scripts/audit_ui_primitives.mjs`
- `scripts/tests/audit_ui_primitives.test.mjs`
- `.superpowers/sdd/progress.md`
- `docs/evidence/v25/step3/**` (Add)

Changes:
- Replaced the partial string scan with an AST-based gate over all 212 Vue SFCs. It detects raw
  controls, tables, forms, native date controls, manual foreign keys and direct overlays, with a
  narrow, documented exception registry. Style scanning covers the shared/global surface.
- Added one token source and mapped Element Plus, typography, spacing, radii, elevation, layout
  and reduced motion to it. Removed the legacy teal root block and global drawer padding reset.
- Applied the V2.5 sample to login, AppShell, PageShell and the dashboard date/table surface.
- Replaced four shell native buttons with Element Plus controls and the dashboard native date
  input with `el-date-picker`.
- Captured login screenshots at 1440×900 and 1024×768 plus an axe login check.

Reason:
- UI changes must be enforced by a real template AST rather than a regex that skips shared
  components, and the approved visual sample must be frozen before module migration.

Verification:
- `node --test scripts/tests/audit_ui_primitives.test.mjs` → PASS (6 tests)
- AST scan parsed 212 SFCs (baseline violations recorded; full blocking deferred to Step 13)
- `pnpm run typecheck` → PASS
- `pnpm run lint` → PASS
- `VITE_API_MODE=http pnpm run build` → PASS
- focused Vitest → PASS (27 tests: theme/navigation/page-model/workspace-copy)
- login axe smoke → PASS
- login screenshots: 1440×900 and 1024×768
- full a11y/mock smoke and 200% zoom/keyboard/reduced-motion are recorded as FAIL/BLOCKED, not PASS

Residual:
- 1,760 page-scoped baseline violations remain; each module removes its own in Steps 4–13.
- Full-route visual acceptance, drawers, 200% zoom, keyboard and reduced-motion evidence → Step 13.

Deferred by approved adjustment:
- import routes/jobs/handlers and their OpenAPI/action artifacts → Step 6
- `EMPLOYEE` grant removal and forward-only binding migration → Step 7
- managed leave preview, overtime and travel routes → Step 9
- management payslip routes → Step 10

When execution begins, append after each step:

```text
### Step N Completed

Modified:
- path

Changes:
- ...

Reason:
- ...

Verification:
- command:
- result:
- evidence:
```

---

## 8. Final Output Contract

At completion, use:

```text
# Implementation Result

## Changed Files
| File | Change |

## Completed Steps
- Step ...

## Verification Result
- executed:
- result:
- evidence:

## Remaining Risks
- ...

## Final Summary
- completed:
- not modified:
- conforms to original Mini Plan: yes/no
- final decision: GO/NO-GO
```

`GO` is allowed only with complete evidence. Any failed, unexecuted or blocked check remains explicit.

---

### Step 13 Completed

Modified:
- `package.json` (add `gate:e2e:real`; replace collection-only final stage with the real evidence verifier)
- `scripts/verify_v25_real_gate_evidence.mjs` (Add)
- `frontend/tests/e2e/real/**` (real clean/upgrade auth, journeys, module suites, 37-route matrix)
- `frontend/playwright.real.config.ts` (auth setup + real Chromium project)
- `scripts/run_v25_real_gate.mjs` (Add; refuses failed/skipped/interrupted/not-run results)
- `scripts/seed_v25_release_fixtures.mjs` (Add/updated; real API fixture provisioning)
- `frontend/tests/unit/timePayrollPages.spec.ts` (bounded cold-loader timeout; identical assertion)
- `docs/v2.5-remediation/2026-11-29-06-08-12-disposition.md` (Add)
- `docs/v2.5-remediation/2026-11-29-06-08-12-disposition.csv` (Add; 1451 evidence rows)
- `docs/implementation/v25/21-final-acceptance.md` (Add)
- `docs/implementation/v25/evidence-index.md` (Add)
- `docs/implementation/v25/M01/sign-off.md` … `M21/sign-off.md` (Add; 21 records)
- `docs/implementation/v25/00-baseline/scan-final-head/**` (Add; post-remediation re-scan)
- `docs/implementation/v25/00-baseline/scan-final-head-supp/**` (Add)
- `evidence/v25/release-browser-final-clean/**` (Add; screenshots + JSON + logs)
- `evidence/v25/release-browser-final-upgrade/**` (Add; screenshots + JSON + logs)

Changes:
- Every one of the 1081 + 162 baseline candidates is retained with source file:line, candidate
  type, module, disposition, replacement/reason, verification and evidence reference. The post-fix
  re-scan (123 + 85) is recorded separately, yielding 1451 unique evidence rows.
- Added an executable real-browser release gate. The gate runs Playwright (never `--list`) and fails
  on any failed, skipped, interrupted or not-run test; missing credentials are `BLOCKED`.
- Executed the complete 58-test suite against a clean install and an upgraded V2.4 database at the
  exact same commit, including positive, negative, permission, import/history, cross-module,
  empty/error/forbidden/partial, four-width, 200% zoom, keyboard, reduced-motion, focus/Escape and
  overlay checks.
- Produced 21 module sign-offs, 37/37 route browser dispositions, and a system GO/NO-GO record.
- Preserved V2.4 payroll history: original run 1 and its 12 employee rows, 2 contracts and 46 audit
  events remain; a separate synthetic run was published by four distinct actors with SOD intact.

Reason:
- A code-complete UI without real browser, database and negative evidence cannot prove V2.5.
  Collection-only Playwright must never be reported as a browser pass.

Verification:
- `pnpm gate:all` → PASS, 22/22 gates (`docs/evidence/v25/step13/gate-all.log`).
- Clean stack `http://127.0.0.1:5181`, commit `2fe5963d`: `node scripts/run_v25_real_gate.mjs`
  → 58/58 passed, 0 failed, 0 skipped (`evidence/v25/release-browser-final-clean/`).
- Upgrade stack `http://127.0.0.1:5182`, commit `2fe5963d`: same command with
  `HRMS_UPGRADE_EMPLOYEE_NO=E002` → 58/58 passed, 0 failed, 0 skipped
  (`evidence/v25/release-browser-final-upgrade/`).
- `node scripts/verify_v25_real_gate_evidence.mjs` → both environments prove 58/58.
- 37/37 routes have 1024/1280/1440/1920 screenshots; zoom and overlay evidence present.
- 1081/1081 and 162/162 baseline candidates dispositioned; 21/21 module sign-offs present.

Failures / blocked:
- **BLOCKED (plan reference):** `E01–E28 from V2.5 05` cannot be resolved from the repository.
  Only V2.3 `E2E-01–E2E-12` and V1 `E01–E10` exist. No identifiers were invented; the available
  58-test real matrix was executed instead. This remains explicit in the final acceptance record.
- Docker registry TLS resets prevented pulling base/build layers for an exact image rebuild. Images
  were packaged from the exact proven source tree with unchanged dependency manifests; `/v1/meta`
  and SPA build SHA both report `2fe5963d` in both environments. No source or dependency changed.

---

## Changed Files Tracking

> This section is part of the final deliverable. The authoritative complete diff is
> `git diff --name-only 980c6de2054bae2a4d172ebb8f2fda3690362af3..2fe5963d` (884 files).

| File | Change |
|---|---|
| `backend/database/migrations/2026_11_29_000100_create_v25_import_platform.php` | Add |
| `backend/database/migrations/2026_11_29_000200_retire_employee_self_service.php` | Add |
| `backend/app/Modules/Platform/**` | Add/change |
| `backend/app/Modules/{People,Organization,Time,Payroll,Talent}/Imports/**` | Add |
| `backend/app/Modules/IAM/Authorization/**` | Change |
| `backend/app/Modules/Time/Http/TimeRequestScope.php` | Change |
| `backend/app/Modules/Payroll/Http/Controllers/PayrollPayslipController.php` | Change |
| `backend/routes/api.php`, `docs/openapi/openapi.yaml` | Change |
| `backend/tests/**` | Add/change |
| `frontend/src/shared/ui/**`, `frontend/src/shared/theme/**` | Add/change |
| `frontend/src/modules/**` | Add/change |
| `frontend/src/router/registry.ts`, generated API/actions | Change |
| `frontend/tests/unit/**`, `frontend/tests/e2e/real/**` | Add/change |
| `frontend/playwright.real.config.ts` | Add |
| `scripts/run_v25_real_gate.mjs`, `scripts/seed_v25_release_fixtures.mjs` | Add |
| `scripts/verify_v25_real_gate_evidence.mjs` | Add |
| `package.json` | Change |
| `docs/v2.5-remediation/**` | Add |
| `docs/implementation/v25/**` | Add/change |
| `docs/evidence/v25/**`, `evidence/v25/**` | Add |
| `docs/adr/0040-v25-management-actor-subject-ui-and-import.md` | Add |

---

# Implementation Result

## Changed Files
| File | Change |
|---|---|
| `package.json` | Added `gate:e2e:real`; final `gate:all` stage now verifies executed real-browser evidence |
| `scripts/verify_v25_real_gate_evidence.mjs` | New fail-closed evidence verifier |
| `frontend/tests/unit/timePayrollPages.spec.ts` | Bounded cold-loader timeout without weakening assertion |
| `docs/v2.5-remediation/2026-11-29-06-08-12-disposition.md` / `.csv` | Candidate disposition ledger |
| `docs/implementation/v25/21-final-acceptance.md` | Final NO-GO record with the blocking plan-reference item |
| `docs/implementation/v25/evidence-index.md` | 37-route and artifact index |
| `docs/implementation/v25/M01..M21/sign-off.md` | 21 module sign-offs |
| `evidence/v25/release-browser-final-clean/**` | Clean exact-HEAD browser evidence |
| `evidence/v25/release-browser-final-upgrade/**` | Upgraded exact-HEAD browser evidence |

## Completed Steps
- Step 1 — baseline and isolated environments: PASS
- Step 2 — governance, ADR and contract: PASS
- Step 3 — UI audit and design shell: PASS
- Step 4 — shared UI primitives: PASS
- Step 5 — real object pickers: PASS
- Step 6 — versioned import platform: PASS
- Step 7 — M01/M19 workbench and account separation: PASS
- Step 8 — M04–M08: PASS
- Step 9 — M09–M12: PASS
- Step 10 — M13–M14: PASS
- Step 11 — M15–M18: PASS
- Step 12 — M02/M03/M21: PASS
- Step 13 — disposition, real browser/E2E and GO/NO-GO: **BLOCKED** on the `E01–E28` plan reference; all executed checks PASS

## Verification Result
- executed: `pnpm gate:all`
- result: **PASS — 22/22 gates**, `docs/evidence/v25/step13/gate-all.log`
- executed: clean real-browser gate at `2fe5963d`
- result: **PASS — 58/58, 0 failed, 0 skipped**
- executed: upgraded V2.4 real-browser gate at `2fe5963d`
- result: **PASS — 58/58, 0 failed, 0 skipped**
- executed: `node scripts/verify_v25_real_gate_evidence.mjs`
- result: **PASS — both evidence sets prove 58/58**
- evidence:
  - `evidence/v25/release-browser-final-clean/summary.txt`
  - `evidence/v25/release-browser-final-upgrade/summary.txt`
  - `docs/evidence/v25/step13/gate-all.log`
  - `docs/implementation/v25/evidence-index.md`
  - `docs/v2.5-remediation/2026-11-29-06-08-12-disposition.csv`

## Remaining Risks
- `E01–E28 from V2.5 05` is absent from the repository; this plan-reference item is **BLOCKED** and
  must be resolved by supplying the authoritative document or approving an equivalent matrix.
- Docker registry TLS failures forced local packaging from the exact source tree; dependency
  manifests were unchanged and both `/v1/meta` and SPA build SHA match `2fe5963d`.
- 50 static candidates remain `运行待验证` because static scanning cannot prove identity-scoped
  behavior; they are explicitly listed, not reported as PASS.

## Final Summary
- completed: Steps 1–13, real clean/upgrade browser proof, import/permission/history/cross-module
  flows, 37-route responsive/keyboard/zoom matrix, 21 module sign-offs and full candidate disposition.
- not modified: V2.4 payroll rules, published snapshots, historical facts and account security were
  preserved; no dependency, migration history, authorization, SOD or field masking was weakened.
- conforms to original Mini Plan: no, because the required `E01–E28 from V2.5 05` evidence set is
  unavailable and has not been executed; this is an unresolved plan-reference conflict.
- final decision: **NO-GO**, with every executed check PASS and one explicit `BLOCKED` requirement.
