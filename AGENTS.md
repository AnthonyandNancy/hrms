# Engineering Rules

These rules are binding for all contributors and coding agents in this repository.

1. **TDD where practical.** Write a failing test for behavior, watch it fail for the right reason, implement the minimum, then green before refactoring. Do not claim a gate passes without running it.
2. **No authorization bypass.** Every `/v1` route is capability-guarded unless it is in the explicit public allowlist (`v1/health`, `v1/meta`). Never add hidden admin shortcuts, permanent superusers or client-trusted capability flags.
3. **One writer per table.** Each table has exactly one owning module. Other modules use `Contracts` or projections; direct cross-module writes and raw `DB::table` access are architecture violations.
4. **Forward-only migrations.** Never edit a migration that has been merged. Correct with a new migration. Migrations use anonymous classes.
5. **No money floats.** Monetary amounts are integer minor units; rates are decimal strings scaled to at least 1e6. Payroll code must not use PHP floats.
6. **Document ADRs.** Irreversible architectural decisions require an Accepted ADR with context, alternatives, consequences, validation and review triggers. Do not silently diverge from an approved decision.
7. **Contracts are law.** OpenAPI 3.1 is the API source of truth. Add or change the spec with the route, and keep `capability:audit` and `arch:test` green.
8. **No real personal data.** Seeds and tests use synthetic names and clearly fake identifiers. Never commit `.env`, credentials, vendor dependencies, SQLite databases or real employee data.
9. **Run the gates before commit.**

```bash
cd backend
php artisan test
vendor/bin/pint --test
vendor/bin/phpstan analyse
php artisan capability:audit
php artisan arch:test
cd ..
node deploy/scripts/openapi-lint.mjs
pnpm openapi:validate
```

The authoritative, fail-fast full matrix is one command from the repository root:

```bash
pnpm gate:all
```

It runs the backend gates with `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit` (never `artisan test`, which OOMs at the 128 MB php.ini limit), then the contract, frontend, product and Playwright-collection gates in order. It stops at the first non-zero exit and has no `|| true`.

10. **UTC storage, explicit business time.** Timestamps are stored in UTC. Business dates are computed from the single company profile's timezone and calendar through the shared clock/calendar contracts.


## V2.5 product and implementation rules

These rules are binding for the V2.5 remediation and refine, but do not replace, rules 1–10 above.

11. **Management actor and employee subject are separate.** The actor comes only from the
    server-side authenticated session. The employee subject is selected explicitly or derived
    from an owning domain record (case, travel record, payslip, payroll run). A management
    command never defaults the subject to the acting account's own employment, and an account's
    employment link does not turn a management page into a self-service page.

12. **Employees are business objects, not accounts.** Creating, importing or converting an
    employee never creates an IAM user, password, role or session by default. Account provisioning
    is an explicit IAM action. Employee history and payroll history must remain valid without an
    employee account. Existing account/employee links and historical actor references are
    preserved.

13. **No employee self-service portal.** `iam.session.manage` remains intrinsic SELF authority for
    password, session and MFA. Business SELF grants must not be added. Removing an existing SELF
    business grant requires a forward-only binding migration, a rewritten management test, and
    evidence that the management path exists first. Never delete users, employments, audit rows or
    authority history to make a migration pass.

14. **Element Plus is the only UI library.** Use Vue 3, TypeScript, Pinia, Element Plus and ECharts
    with the shared V2.5 design tokens. Do not add Naive UI or a second component library. Do not
    introduce CDN/remote font dependencies. Pages use shared page, table, search, form and overlay
    primitives; no raw foreign-key text entry and no global reset of `.el-*` internals.

15. **Import goes through the versioned platform and an owning domain command.** The generic import
    job owns upload/template/preview/commit/row-result/error-file/audit state. Each domain owns its
    template schema and handler. A web import handler must not use
    `Platform/Migration/Adapters/DatabaseMigrationTarget`, raw cross-domain `DB::table` writes,
    shell commands or user-supplied server paths. Preview performs zero business writes. Commit
    reauthorizes and revalidates at execution. Employee import never creates IAM accounts, and
    published payroll or other immutable history is never an import target.

16. **Contracts, routes, actions and tests move together.** OpenAPI 3.1 remains the source of
    truth. A new operation must land with its registered capability-guarded route, negative tests,
    page/action manifest and generated artifacts in the same change. Do not create unreachable
    contract stubs or weaken the OpenAPI/route/action gates. A route must not exist without a
    contract, and a contract must not describe a route that does not exist.

17. **V2.5 is evidence-driven.** Every module produces a sign-off record with real negative and
    positive API/DB/browser evidence and downstream assertions. Every `06–08/12` candidate is
    dispositioned; an old gate PASS or the mere existence of a route is not V2.5 evidence.
    Unexecuted checks are `BLOCKED`, failed checks are `FAIL`, and neither may be reported as
    `PASS`. V2.4 payroll rules, rule versions, immutable snapshots, historical facts and account
    security must not be weakened.
18. **V2.6 design-system and employee navigation.** Before changing shared UI primitives or the
    employee/movement/approval navigation, read
    `docs/superpowers/plans/2026-11-30-v26-remediation-implementation-plan.md`,
    `docs/05-ui-guidelines.md` and ADR-0041. Search uses SearchPanel/SearchField, forms use
    BusinessForm/BusinessField, and object references use compact lazy pickers. Menu grouping is
    display-only; do not use a menu group as an authorization selector. The V2.6 remediation does
    not add a full `gate:all` requirement.

## V2.7 IAM remediation rules

These rules are binding for V2.7 and refine, but do not replace, rules 1–18.

19. **Keep the management back office.** V2.7 must not restore employee self-service, add a
    tenant/SaaS control plane, force MFA or introduce an external authorization service. The
    management actor, intrinsic `iam.session.manage` authority and explicit management workflows
    remain unchanged.
20. **One IAM and one authorization path.** Do not introduce a second IAM, a second permission
    evaluator, a second page catalog, a second role-write path or dual-track authorization.
    Routes, components, APIs, actions, capabilities, scopes and field ceilings are code-owned and
    compiled; database publication may only select from that compiled whitelist. Page access,
    `menu_visible`, action execution, object scope and field ceiling remain independent decisions.
21. **Do not change business algorithms.** V2.7 does not modify payroll algorithms, the payroll
    publication state machine, the workflow/approval state machine, money handling or business
    data. Any necessary business change is a separate approved plan adjustment.
22. **Evidence cannot be inferred from a fast path.** A focused test, typecheck, lint, build,
    fixture or mock run is not a substitute for the required real integration evidence. Run the
    affected contract/unit/feature/typecheck/lint/build gates and the smallest real closed loop;
    record unexecuted checks as `NOT RUN`, never as `PASS`. V2.7 does not require full `gate:all`,
    the full E01–E32 matrix, the 21-module real-data matrix or every visual baseline.
