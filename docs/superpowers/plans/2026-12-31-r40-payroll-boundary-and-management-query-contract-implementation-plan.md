# R40 Payroll Boundary and Management Query Contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Freeze payroll parameter interpretation in explicit company business time and make management query contracts express and enforce explicit employee, authorized collection, narrowing filter, or explicit self intent.

**Architecture:** Shared Time converts stored instants to company business dates. Payroll resolves parameter versions once per locked run and calculations load the exact locked versions. Time read endpoints parse an explicit read intent before reusing existing object authorization, while OpenAPI carries a JSON-Schema overlay for cross-parameter query forms and generated frontend types stop constructing implicit-self requests.

**Tech Stack:** Laravel/PHPUnit, PHP 8 with shared domain contracts, OpenAPI 3.1, Node 24, pnpm, Vue 3/TypeScript, Vitest, existing Redocly/openapi-typescript tooling.

**Spec:**

- `docs/superpowers/specs/2026-12-31-r40-payroll-boundary-and-management-query-contract-requirements.md`
- `docs/superpowers/specs/2026-12-31-r40-payroll-boundary-and-management-query-contract-design.md`

## Execution Status

状态：**COMPLETE**。Task 1-8 已执行；下方清单保留计划步骤和 TDD 顺序，最终结果以本状态及以下验证记录为准。

- Task 1-4 已完成公司业务日期转换、参数日期类型化、锁定版本加载、快照结构版本 3、批次级时间段冻结和演示测试时钟固定。
- Task 5 已将管理读取的显式主体方法与会话本人能力分开；单员工读取缺少主体返回 `SUBJECT_REQUIRED`，显式 `scope=self` / `view=my` / `view=self` 继续使用既有 SELF 授权。
- Task 6 已补齐 OpenAPI 参数和 `x-query-schema` 跨参数语义，并重新生成 `frontend/src/generated/api.ts`。
- Task 7 已让 Time API 拒绝构造无主体管理请求；请假和考勤页面仅在显式本人入口使用本人员工标识，管理默认路径不再从账号任职推导。
- 小幅偏差：没有新增单独的跨参数代码生成器。标准 required/enum 与逻辑查询 Schema 保留在 OpenAPI；前端调用边界使用明确输入校验阻止非法形态，真实行为由 PHP 契约/Feature 测试核对。
- 权威验证：`pnpm gate:all` 通过 22 个门禁；完整 PHPUnit 3,838 tests，3,831 passed，7 skipped，0 failed。

## Global Constraints

- No authorization bypass or new business SELF grant.
- Management queries never infer the acting account's employment from an omitted parameter.
- Only resources owned by the authenticated account may use the session principal.
- Team/collection scope intersects with an employee filter; the filter never enlarges authorization.
- Payroll effective intervals remain `[effective_from, effective_to)`.
- Payroll parameters are selected from the run cutoff's company business date and calculations reuse the locked version.
- No payroll algorithm, monetary rule, state machine, migration, or historical fact changes.
- OpenAPI 3.1 remains the public API source of truth.
- TDD is mandatory: observe the focused test fail for the intended reason before changing production code.
- Use `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit`; do not use `artisan test`.
- Do not commit or create branches in this run.

---

### Task 1: Convert Stored Instants to Company Business Dates

**Files:**
- Modify: `backend/app/Shared/Time/BusinessDate.php`
- Modify: `backend/app/Shared/Time/CompanyBusinessDate.php`
- Test: `backend/tests/Unit/Time/BusinessDateTest.php`
- Test: `backend/tests/Unit/Shared/SharedSingleCompanyContractTest.php`

**Current behavior:** `BusinessDate::today()` can convert the clock's current instant, and `CompanyBusinessDate` resolves today or a supplied date. There is no shared method that converts an already stored instant to the company business date.

**Change:**
- Add a pure `BusinessDate` conversion that accepts an absolute `DateTimeInterface` and an IANA timezone.
- Add `CompanyBusinessDate::fromInstant(DateTimeInterface $instant): BusinessDate`, reading the profile timezone once through `CompanyProfileReader`.
- Reuse the same timezone validation and date construction as `today`.
- Do not change clock behavior or business-date storage.

**Requirement / Design:** R40 payroll company timezone and reproducible parameter date; Design “Shared Time” and “数据”.

**Dependencies:** None.

- [ ] Add a unit test at `2026-12-31T16:30:00Z` with company timezone `Asia/Shanghai`; assert the business date is `2027-01-01`, proving the stored instant is not truncated as UTC.
- [ ] Run the focused test and verify it fails because the conversion method is absent.
- [ ] Implement the conversion and delegate `today()` to the same timezone logic.
- [ ] Extend the shared contract shape test for `fromInstant`.
- [ ] Re-run the focused unit and shared-contract tests.

### Task 2: Make Payroll Parameter Resolution Date-Typed and Add Exact Version Loading

**Files:**
- Modify: `backend/app/Modules/Payroll/Services/TaxParameterResolver.php`
- Update callers in:
  - `backend/app/Modules/Payroll/Services/SnapshotService.php`
  - `backend/app/Modules/Payroll/Services/CalculationService.php`
- Test: `backend/tests/Feature/Payroll/SeedPayrollParametersCommandTest.php`
- Test: `backend/tests/Feature/Payroll/PayrollReopenTest.php`
- Test: `backend/tests/Feature/Payroll/BenefitVersionHistoryTest.php`
- Test: `backend/tests/Feature/Payroll/SeedDemoPayrollRunCommandTest.php`

**Current behavior:** `versionFor`, `taxTable`, and `insuranceRule` accept strings and truncate the first ten characters. Calculation loads a version selected for the current cutoff and then compares it to the locked snapshot version.

**Change:**
- Change effective-version APIs to accept `BusinessDate`.
- Keep `[effective_from, effective_to)` and fail-closed behavior unchanged.
- Add `taxTableForVersion(string $version): TaxTable` and `insuranceRuleForVersion(string $set, string $version): array`.
- Exact loaders query the specified parameter set/version and perform the existing completeness, mixed-version, and missing-rule checks; they do not select by date.
- Update direct tests and production callers to pass a `BusinessDate` or an exact locked version.

**Requirement / Design:** R40 historical/frozen parameters and failure close; Design “参数版本”.

**Dependencies:** Task 1 for production callers.

- [ ] Add a resolver boundary test proving `effective_to == BusinessDate` is excluded and the previous day is included.
- [ ] Add an exact-version test proving a version can still be loaded by its locked identifier after a later version exists.
- [ ] Run both focused tests and verify the new signatures/loaders are missing.
- [ ] Implement the date-typed selection API and exact-version loaders without changing interval comparisons.
- [ ] Update existing date-string test calls to `BusinessDate::from(...)`.
- [ ] Re-run the payroll resolver-adjacent feature tests.

### Task 3: Freeze Payroll Time Context and Reuse Locked Versions During Calculation

**Files:**
- Modify: `backend/app/Modules/Payroll/Services/SnapshotService.php`
- Modify: `backend/app/Modules/Payroll/Services/CalculationService.php`
- Modify: `backend/app/Modules/Payroll/Services/PayrollRunService.php` only if the resolved run-level context must be passed internally.
- Test: `backend/tests/Feature/Payroll/SnapshotServiceTest.php` or the closest existing snapshot feature test
- Test: `backend/tests/Feature/Payroll/PayrollCalculationTest.php` or the closest existing calculation feature test

**Current behavior:** Each employee snapshot resolves versions again from the cutoff string. Payload schema version 2 stores versions but not the company timezone or parameter business date. Calculation re-selects effective versions and receives the current company timezone from its caller.

**Change:**
- Resolve company timezone, parameter business date, and all three parameter versions once for the run before creating employee snapshots.
- Store the timezone, business date, cutoff, and selected versions in payload schema version 3.
- Use the same context for every employee snapshot.
- Make calculation load the exact versions named by the snapshot.
- Use the captured timezone from a version-3 payload for calculation context.
- Accept legacy version-2 snapshots for exact-version loading. Do not backfill or rewrite them.
- Reject an unsupported schema version or missing locked version instead of reselecting from the current date.

**Requirement / Design:** R40 batch determinism, historical preservation, no mixed versions; Design “薪资快照”, “已锁定版本”, “建立并计算薪资批次”.

**Dependencies:** Tasks 1 and 2.

- [ ] Add a snapshot test with cutoff `2026-12-31T16:30:00Z` and `Asia/Shanghai`; assert schema version 3, business date `2027-01-01`, captured timezone, and selected versions.
- [ ] Add a second employee assertion proving the same run stores one version set.
- [ ] Add a calculation test that changes the current clock or latest effective version after locking; assert calculation still uses the locked version.
- [ ] Run the focused tests and verify current schema version 2 / re-selection behavior fails the assertions.
- [ ] Implement run-level context resolution and exact-version calculation.
- [ ] Preserve version-2 reads and add a focused compatibility assertion.
- [ ] Re-run payroll snapshot and calculation tests.

### Task 4: Make Demo Payroll Verification Independent of the Machine Date

**Files:**
- Modify: `backend/tests/Feature/Payroll/SeedDemoPayrollRunCommandTest.php`
- Reuse: `backend/app/Shared/Time/FrozenClock.php`

**Current behavior:** The command test uses the real system clock while parameter fixtures end on `2026-12-31`, so execution on that date fails.

**Change:**
- Bind a `FrozenClock` in the test setup to a fixed in-period cutoff.
- Make the synthetic parameter range cover the frozen business date using the same half-open fixtures.
- Keep the no-parameter refusal, no-salaried-employment refusal, CALCULATED stop, no auto-approval/publication, and idempotency tests.
- Do not ask the command to create parameters or change production time behavior.

**Requirement / Design:** R40 demonstration batch determinism; Design “建立并计算薪资批次”.

**Dependencies:** Tasks 1-3.

- [ ] Add a frozen clock and update the fixture range.
- [ ] Run the two previously deterministic tests first and verify the pre-change suite still reproduces the date-dependent failure when the clock is set to `2026-12-31`.
- [ ] Apply the fixture-only correction and re-run the full `SeedDemoPayrollRunCommandTest`.
- [ ] Wake the frozen clock across a version boundary in a separate test and assert the selected version follows the cutoff business date.

### Task 5: Separate Explicit Management Subject Reads from Session-Self Reads

**Files:**
- Modify: `backend/app/Modules/Time/Http/TimeRequestScope.php`
- Modify:
  - `backend/app/Modules/Time/Http/Controllers/AttendanceController.php`
  - `backend/app/Modules/Time/Http/Controllers/LeaveController.php`
  - `backend/app/Modules/Time/Http/Controllers/OvertimeController.php`
  - `backend/app/Modules/Time/Http/Controllers/OvertimeRequestController.php`
  - `backend/app/Modules/Time/Http/Controllers/TravelController.php`
- Test:
  - closest feature tests under `backend/tests/Feature/Time/`

**Current behavior:** `subjectEmployment()` rejects management omissions but falls back to the account employment for an effective SELF scope. Several read operations therefore accept omission as implicit self.

**Change:**
- Add an explicit management-subject method requiring an employee id before delegation to existing employment authorization.
- Keep the existing session-self helper only for explicit self mode and legitimate command behavior.
- Update single-employee reads to require explicit `employment_id`.
- Treat omitted management subject as `SUBJECT_REQUIRED`.
- Keep explicit `scope=self` / `view=my` self modes subject to existing SELF authority.
- For overtime requests, expose/accept explicit `view=self` as the self form and require either an explicit employee, authorized `view=team`, or explicit `view=self`.
- Preserve the current team/employee intersection and existing hidden/not-found behavior for employees outside scope.

**Requirement / Design:** R40 management/personal separation and intersection rule; Design “管理查询”.

**Dependencies:** None; independent of payroll tasks.

- [ ] Add feature tests proving an account with a linked employment still receives 422 for omitted management subjects on attendance, leave balances/ledger, overtime settlement, and timeoff balance reads.
- [ ] Add a test proving explicit `view=self` works only for an actor retaining the existing SELF authority, while omission remains invalid.
- [ ] Add a test proving `view=team&employment_id=<team member>` returns only that member and an outside employee keeps the existing hidden/refusal result.
- [ ] Run these tests and observe current implicit-self behavior fail the new expectations.
- [ ] Implement the explicit read helper and update the affected GET handlers.
- [ ] Re-run the focused Time feature tests.

### Task 6: Publish Machine-Readable Management Query Forms in OpenAPI

**Files:**
- Modify: `docs/openapi/openapi.yaml`
- Modify: `backend/tests/Contract/OpenApiContractTest.php` or add a focused query-contract test under `backend/tests/Contract/`
- Regenerate: `frontend/src/generated/api.ts`

**Current behavior:** The nine affected operations omit or mark optional parameters that management reads require. Description text does not encode cross-parameter combinations.

**Change:**
- Add the missing export date parameters and mark single-employee management parameters required.
- Add/document overtime `view=self|team`.
- Describe leave `scope`, overtime `view`, and travel `view` as explicit query modes.
- Attach a named logical query JSON Schema through `x-query-schema` to multi-form operations. Use `anyOf` where employee and team can coexist; never use `oneOf` for team-plus-employee narrowing.
- State that collection modes are bounded by existing authorization, not company-wide powers.
- Keep capability, route, response, and authorization semantics unchanged.
- Generate the TypeScript API artifact from the updated spec.

**Requirement / Design:** R40 contract completeness and machine-readable query forms; Design “跨参数契约”.

- [ ] Add a failing contract test that asserts the confirmed required parameters and `x-query-schema` forms for all affected operations.
- [ ] Run it and verify the current OpenAPI fails on missing/optional declarations and missing query schemas.
- [ ] Update OpenAPI without changing paths or security declarations.
- [ ] Run the focused contract test and existing OpenAPI contract tests.
- [ ] Regenerate API types with `pnpm openapi:generate`.

### Task 7: Replace Optional Query Bags with Valid Management Query Intents in the Frontend

**Files:**
- Modify Time API types/functions:
  - `frontend/src/modules/time/attendance/api.ts`
  - `frontend/src/modules/time/leave/api.ts`
  - `frontend/src/modules/time/overtime/api.ts`
  - `frontend/src/modules/time/travel/api.ts`
- Modify management pages with implicit-self fallbacks:
  - `frontend/src/modules/time/leave/pages/LeaveWorkspacePage.vue`
  - other callers surfaced by strict TypeScript/typecheck
- Test: closest Vitest tests beside these modules/pages

**Current behavior:** Query types allow missing management subjects. The leave management page calls balance/request APIs without a subject when the account has an employment but no managed subject. Generic package calls allow the same omission.

**Change:**
- Represent employee, collection, collection-plus-employee-filter, and explicit self as distinct typed forms where an API supports them.
- Require employee/date inputs for single-employee and export calls.
- Do not fetch when a management page has no valid subject or collection selection.
- Render the existing selection prompt/empty state rather than a server 422.
- Preserve explicit team view, employee narrowing, and existing explicit self behavior.
- Do not add UI permissions or infer self from account employment.

**Requirement / Design:** R40 no implicit management subject and intersection semantics; Design “前端”.

**Dependencies:** Task 5 for runtime modes; Task 6 for final contract shape.

- [ ] Add a page/API test proving a management actor with an employment link but no selected subject does not issue `/leave/balances` or `/leave/requests`.
- [ ] Run it and verify the current fallback branch issues the request.
- [ ] Tighten API parameters and remove the fallback branch.
- [ ] Add assertions for explicit employee, team+employee filter, and explicit self forms.
- [ ] Re-run focused Vitest tests and frontend typecheck.

### Task 8: Complete Cross-Module Verification and Update Plan State

**Files:**
- Update checkboxes in this plan with actual outcomes.
- No production changes should be added here unless a failed verification identifies a defect.

**Change:** Run focused and full verification, compare every Requirement acceptance item, and record exact evidence.

**Dependencies:** Tasks 1-7.

- [ ] Run focused PHPUnit suites for Shared Time and payroll first.
- [ ] Run focused Time feature suites covering explicit subject, explicit self, team/employee intersection, outside-scope behavior, and no implicit fallback.
- [ ] Run contract tests, `node deploy/scripts/openapi-lint.mjs`, `pnpm openapi:validate`, and `pnpm openapi:check`.
- [ ] Run frontend targeted Vitest tests, `pnpm typecheck`, `pnpm lint`, and build if the repository gate requires it.
- [ ] Run the authoritative repository gate: `pnpm gate:all`.
- [ ] Fix failures caused by this change and re-run the failed gate and final gate.
- [ ] Check the Requirement acceptance list and record PASS / NOT RUN with evidence; never label unexecuted checks PASS.

