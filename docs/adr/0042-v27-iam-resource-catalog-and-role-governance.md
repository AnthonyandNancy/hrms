# ADR-0042: V2.7 IAM resource catalog and role governance

- **Status:** Accepted — 2026-11-30
- **Supersedes:** none
- **Amends:** ADR-0027, ADR-0028, ADR-0033 and ADR-0036, but only where this ADR changes their page-catalog, action-manifest, role-template or authorization-publication rules. All other decisions in those ADRs remain in force.
- **Decision owner:** Product + Engineering
- **Source requirements:** approved V2.7 IAM permission remediation scope
- **Implementation plan:** `docs/superpowers/plans/2026-11-30-v27-iam-permission-remediation-implementation-plan.md`
- **Baseline:** `fe5a6c0c`
- **Inventory baseline:** `028d6e23` is historical only. Every implementation step must re-scan the actual code, routes and database indexes before changing them.

## Context

V2.6 left IAM with two competing descriptions of the truth. Some ADRs describe the page catalog,
page/action manifest and role templates as code-owned registration data; existing database tables
also expose page grants, menu overrides and mutable role metadata. Without a clear split, a V2.7
implementation could create a second page catalog, let a database row invent an executable
capability, or treat a hidden menu entry as an authorization denial.

The remediation must improve IAM administration without adding a second IAM, a second permission
evaluator or a second role-authorization write path. It must also preserve the management back
office: V2.7 does not reintroduce employee self-service, tenant/SaaS authorization, forced MFA,
external authorization services or business SELF grants.

## Decision

### 1. Code-owned executable contract

The **Code-owned executable contract** is the complete, compiled and executable surface:

- registered routes and the registered Vue route/component allowlist;
- OpenAPI operations, server controllers and API method contracts;
- executable action keys and their capability middleware;
- capability codes and their resource types;
- the fixed anchor registry; and
- each resource's field-profile ceiling and allowed scope.

The contract is enforced by the repository's **compiled whitelist**. A capability, page, action,
component, route or API that is absent from the compiled contract does not exist at runtime,
regardless of any database row. Database input cannot widen the
route/component/API/action/capability/scope/field ceiling.

The application must not load arbitrary components, scripts, URLs, SQL, or controllers from the
database. No administrator-authored `condition_json`, SQL predicate, arbitrary component path or
arbitrary capability string is allowed.

### 2. Database-published runtime metadata

The **Database-published runtime metadata** is mutable publication and authorization state:

- `iam_pages` contains only known, code-defined page keys plus Chinese display metadata, sort order,
  publication state and enablement;
- `iam_page_actions` contains publication relations between known page keys and known action keys,
  plus Chinese labels, sort order and enablement;
- `menu_visible` is navigation display state for a published page;
- role page/action grants, user-role assignments and effective authority state;
- `catalog_version` is the database's recorded version of the compiled contract from which those
  rows were published; and
- `source_binding_key` records deterministic provenance for authority rows. In the V2.7 schema,
  `authority_bindings.source_binding_key` is required and non-null. Every role-derived/direct
  binding write must supply a stable deterministic source key, and migration/legacy reconciliation
  must preserve it.

A publication command may add, label, reorder, hide or disable known rows. It may not create an
unknown page, component, path, API, action or capability. If persisted metadata no longer matches
the compiled contract or `catalog_version`, the runtime fails closed for the affected rows and
reports the mismatch; it never falls back to a second catalog.

The current `role_pages` relationship is migrated to the V2.7 page identity by a forward-only
migration. This ADR defines the target boundary; it does not itself create or alter a table.

### 3. One projection, five independent questions

Page access, menu visibility, action execution, object scope and field ceiling are five independent
questions. Passing one does not imply passing another:

| Question | Required decision |
| --- | --- |
| Page access | The page must be code-registered and published/active, and the caller must hold an effective page grant. `DRAFT/DISABLED/RETIRED` pages deny runtime access; `menu_visible` remains display-only. A page grant never authorizes its actions. |
| menu visibility | `menu_visible` controls only whether navigation offers the page. Hiding a menu item does not deny a valid deep link; showing one does not grant access. |
| action execution | The action must be code-registered, its endpoint must require the same code-owned capability, and the caller must hold an effective binding for that capability. A page grant never grants an action. |
| object scope | The evaluator must compare the requested object with the binding's actual anchor type and `actual anchor_id`, on the business date, using the fixed anchors `SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/CASE/PAYROLL_RUN/COMPANY`. The anchor type alone is insufficient. |
| field ceiling | Field visibility is the lowest of the code-declared resource ceiling and the effective binding profile. Profiles are exactly `P0_PUBLIC/P1_INTERNAL/P2_SENSITIVE/P3_RESTRICTED`; a binding can never raise a code ceiling. |

Publishing a page or action relation never grants a role. A page grant never grants an action. A
new action relation is dark until an authorized role grant is written. All server routes remain
capability-guarded except the exact existing public allowlist.

The `/me/permissions` response, navigation, action visibility and administrator permission preview
read a **single projection** of the same effective page, action, scope and field decisions. There
must be no second permission evaluator or client-trusted capability flag.

### 4. Role governance and protected super administrator

The role model has exactly one protected role. The invariant is: the only protected role is
`SUPER_ADMIN`. It cannot be deleted, renamed, deactivated or stripped of recovery access while it
is needed to preserve administration.

- The wildcard is reserved: only `SUPER_ADMIN` may hold the wildcard, and it never bypasses
  object-level separation-of-duties checks.
- The system must retain at least one active, login-capable, recoverable SUPER_ADMIN.
- Every other role template, including `SYSTEM_ADMIN`, is a normal editable role after first
  installation, with explicit grants only and no wildcard. In other words, normal role templates
  are ordinary editable roles after first installation; protecting them or giving them a wildcard
  is forbidden.
- A role's page set and action set are separate grants. Adding or publishing a page/action does
  not grant it to any role.
- An update of a user's role bindings commits all additions, changes and removals in one
  transaction. There is no sequence of partial POST/DELETE calls that leaves a half-applied role
  set.
- Reconciliation of role-derived bindings uses the required stable `source_binding_key` and the
  actual anchor/validity/field data; it must not guess ownership from capability and anchor type
  alone.

### 5. Legacy write capabilities are migration inputs only

`iam.role.manage`, `iam.menu.manage`, `iam.user.manage` and `iam.binding.manage` are legacy
compatibility names. They may be read by an explicit migration mapping so existing authority is
not silently discarded, but they must not authorize new write endpoints. New IAM write endpoints
use the V2.7 resource/action contract and their own capability checks.

Existing users, active sessions, authority history, audit evidence and employment links remain
auditable throughout the migration. Destructive cleanup is not an acceptable way to make the
catalog converge.

## Alternatives considered

1. **Keep both code and database as independent page catalogs.** Rejected: two catalogs inevitably
   drift, and a database-only page can become an unreachable or unsafe executable surface.
2. **Let database rows load arbitrary components, URLs, scripts or capabilities.** Rejected:
   creates code execution, SSRF and authorization-bypass paths outside review.
3. **Retain `SYSTEM_ADMIN` as a second wildcard role.** Rejected: recovery authority needs one
   auditable protected role, not two indistinguishable superuser paths.
4. **Treat menu visibility as page authorization.** Rejected: hidden navigation must not block a
   legitimate deep link, and a visible menu must not replace a server-side grant.
5. **Grant page and action access together.** Rejected: read access to a page must not imply
   mutation, export, approval or administration.
6. **Build a compatibility evaluator beside the existing one.** Rejected: two evaluators give
   different answers during rollout and make revocation evidence unreliable.

## Consequences

- Catalog publication becomes versioned and fail-closed. A code contract update requires a
  forward-only publication/migration path when persisted rows need to change.
- Hiding a menu remains a UI information-architecture action, not a revocation control.
- Role administration has one protected recovery role and one ordinary editable template surface.
- Role changes must be transactional and provenance-aware, which requires more explicit tests than
  incremental grant calls.
- Legacy capabilities can remain readable during migration, but they cannot become a permanent
  parallel authorization path.
- V2.7 does not change payroll algorithms, payroll publication states, workflow/approval states,
  immutable history or business data.

## Validation

The Step 1 governance gate is:

```bash
cd backend
../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit tests/Architecture/V27IamGovernanceTest.php
cd ..
git diff --check
```

`backend/tests/Architecture/V27IamGovernanceTest.php` asserts this ADR and the V2.7 governance
index remain present and repository-relative. Later V2.7 steps must add executable evidence for
catalog/version convergence, compiled page/action coverage, page access versus menu visibility,
transactional role updates, real anchor ids and field ceilings, and protected-superadmin recovery.
Unexecuted checks must be reported as `NOT RUN`, not as `PASS`.

## Review triggers

Review this decision if any of the following occurs:

- a page, action, API, component, scope or field must be created outside the compiled contract;
- a database publication wants to invent a capability, component, route or executable string;
- a view wants to conflate page access with menu visibility or action execution;
- a role other than `SUPER_ADMIN` needs the wildcard or protected status;
- a user-role update cannot be committed atomically;
- a role-derived/direct binding write cannot supply or preserve `source_binding_key`;
- a legacy IAM write capability is proposed for a new endpoint; or
- a V2.7 change would alter payroll, approval, publication or other business algorithms.
