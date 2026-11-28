# ADR-0040: Management actor, employee subject, Element Plus UI and versioned import

- **Status:** Accepted — 2026-11-28
- **Supersedes:** none
- **Amends:** ADR-0035, ADR-0036 (only where this ADR is more specific)
- **Decision owner:** Product + Engineering
- **Source requirements:** `FactoryHR_V2.5整改包.zip` (`00`, `01`, `02`, `03`, `09`), approved by the user
- **Implementation plan:** `docs/superpowers/plans/2026-11-28-v2-5-remediation-implementation-plan.md`
- **Baseline:** `980c6de2054bae2a4d172ebb8f2fda3690362af3`

## Context

The current system still models the product around an employee self-service portal. The
authenticated account's employment is the default subject for attendance, leave, overtime,
travel and payslips; `EMPLOYEE` role templates grant SELF business capabilities; and several
management forms require manual internal IDs. V2.5 restores the intended product: a
single-company internal HR administration back office in which employees are managed business
objects, not necessarily login users.

Four decisions are coupled and cannot be implemented safely as independent UI changes:

1. who the acting principal is, and who the managed subject is;
2. whether an employee needs an IAM account;
3. which UI component library and design-source contract is authoritative;
4. how bulk data enters the system without bypassing domain ownership.

This ADR records the approved direction before routes, controllers, migrations or pages change.
V2.4 payroll rules, historical snapshots, versioned facts, audit and account security remain in
force.

## Decision

### 1. The management actor and employee subject are separate

- The **actor** is always the authenticated IAM account from the server-side session. No request
  body, query parameter, header or client capability flag may name or impersonate the actor.
- The **subject** is either:
  - an employee employment selected explicitly through a permission-scoped object picker;
  - the subject derived from an owning domain record (for example an existing leave case,
    travel record or payslip); or
  - no employee subject for run-centric, organization-centric or account-only pages.
- A management command never defaults the subject to the actor's own employment. The caller
  having an employment link does not turn a management page into a self-service page.
- An actor who is also an employee may explicitly select themself as the managed subject. The
  command remains a management command, requires the management capability and data scope, and
  remains subject to the owning workflow's anti-self-approval invariant.
- Page metadata declares `actorMode` and `subjectMode`. A protected page cannot be marked
  `public`; a managed-subject page cannot be accepted without an explicit subject contract.
- Row scope and field policy are resolved server-side from the effective binding. Hiding a button
  is never an authorization boundary.

### 2. An employee is a People business object, not an IAM account

- Creating, importing or converting an employee never creates a user, password, role binding or
  session by default.
- Account provisioning remains an explicit IAM administration action.
- Employee history, employment, contract, time facts and payroll remain valid when no account
  exists.
- Existing accounts and historical actor references are preserved. A role migration may revoke
  obsolete self-service business grants, but it may not delete users, employments, audit rows or
  authority history, and it may not auto-upgrade a mixed account to COMPANY scope.
- `iam.session.manage` remains the intrinsic SELF capability for password, session and MFA
  management.

### 3. Element Plus is the only UI component library

- Vue 3, TypeScript, Pinia, Element Plus and ECharts remain the stack. Naive UI or a second
  component library is not introduced.
- Visual values come from the shared V2.5 tokens under `frontend/src/shared/theme/`; pages do not
  invent their own palette, spacing, radius, shadow or motion values.
- Shared primitives own page state, tables, search, forms and overlays. Direct raw controls,
  free-text foreign keys and global `.el-*` resets are audit failures unless explicitly excepted
  with a reason, owner and expiry.
- Overlays preserve 24 px body padding (16 px on narrow screens), fixed header/footer, scrollable
  body, focus entry/return, Escape support and dirty-close protection.
- All assets are local; no public CDN, remote font or external runtime dependency is allowed.
- Permission filtering stays server/session-driven. Visual migration cannot widen access.

### 4. Import is a versioned platform with domain-owned execution

- One generic import-job contract owns upload, template metadata, preview, commit, row results,
  retry, error-file access and audit. It does not own business records.
- Each domain owns its template schema and handler. A handler must call the owning domain command
  or service. It must never use the offline `DatabaseMigrationTarget`, raw cross-domain table
  writes, shell commands or server file paths.
- Templates are backend-versioned. The backend is the single source of Chinese headers, stable
  keys, required fields, allowed values and validation. Frontend and backend must not maintain
  separate header lists.
- Preview performs zero business writes and is bound to actor, file hash, schema version, data
  scope, business date and expiry.
- Commit requires an explicit preview hash and idempotency key, and rechecks the current actor,
  capability, data scope, object validity and concurrency before each domain command.
- Success and failure are recorded per source row. The platform never claims whole-file atomicity
  unless the owning domain genuinely provides it.
- Uploaded files and error files are private, authorized and audited. Formula prefixes (`=`, `+`,
  `-`, `@`) are escaped on export; macros, formulas, external links, duplicate/unknown/missing
  columns and oversized files/rows/columns are rejected.
- Employee import never creates IAM accounts. Published payroll and other immutable history are
  never import targets.

### 5. Self-service routes are retired only after consumer checks

- Management behavior and routes land before old SELF routes are removed.
- A SELF route may be retained only for a genuine device/integration/security consumer with its
  own dedicated authorization. It is not exposed as management navigation.
- Existing tests that assert self-service behavior are rewritten into stricter management
  actor/subject tests; they are not deleted to obtain a green suite.

## Alternatives considered

1. **Rename the existing self-service pages and keep SELF defaults.** Rejected: the backend would
   continue resolving the logged-in employee, producing wrong subjects, balances and payslips.
2. **Require every employee to have a login.** Rejected: employees are managed records, and the
   approved product explicitly excludes employee self-service.
3. **Keep manual foreign-key text entry as a fallback.** Rejected: it permits wrong employees,
   contracts or schemes and bypasses purpose-scoped lookup.
4. **Expose the offline migration adapter to the web.** Rejected: it performs raw cross-domain
   writes, accepts source paths and lacks the actor/scope/audit contract of a web command.
5. **Let the frontend own import template headers.** Rejected: it creates a second validation
   source and guarantees drift.
6. **Delete SELF routes first and rely on UI migration later.** Rejected: existing accounts would
   be locked out and the migration would create avoidable regressions.
7. **Use a second UI library for the new look.** Rejected: duplicated components, inconsistent
   accessibility and a larger runtime.

## Consequences

- Capability, page, action, route, OpenAPI and generated artifacts must change together.
- New management routes require new negative authorization tests and real browser evidence.
- A forward-only role-binding migration is required before employee self-service is removed.
- Object pickers and server-side reference validation become mandatory for management forms.
- Import job/row storage and template schemas are new owned Platform data.
- Existing tests that encode self-service assumptions will fail and must be rewritten for
  management semantics.
- The plan is executed in dependency order. Contract-first route declarations that would fail the
  existing “OpenAPI operation has a registered capability-guarded route” gate are added together
  with their route in the owning step rather than as stubs.

## Validation

- `backend/tests/Contract/V25ManagementContractTest.php` proves the import capabilities, actor/
  subject page metadata and removal of self-service business grants is gated by Step 7.
- `frontend/tests/unit/pageModel.spec.ts` proves every live page declares an actor and subject
  mode and that public/protected actor modes are mutually exclusive.
- `frontend/src/router/registry.ts` remains at 37 routes; no route is invented to satisfy a UI
  label change.
- `php artisan capability:audit`, `php artisan arch:test`, OpenAPI lint, the action-manifest gate,
  typecheck, unit tests and `pnpm gate:all` remain required.
- Each new management/import route must add OpenAPI, capability middleware, negative tests and
  page/action parity in the same change.

## Review triggers

- introducing an employee self-service portal or employee login;
- adding a non-SELF use case for an existing SELF capability;
- changing the import template contract or commit/authorization semantics;
- adding a second UI library or remote asset dependency;
- changing the actor/subject model for payroll, time facts or approval;
- any request to weaken the OpenAPI/route/action parity gates.
