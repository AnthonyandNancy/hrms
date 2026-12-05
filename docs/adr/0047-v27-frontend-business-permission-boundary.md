# ADR-0047: Frontend business permission boundary

## Status

Accepted — 2026-12-05

## Amends

Amends: ADR-0033, ADR-0035, ADR-0036, ADR-0042

## Context

- **Decision owner:** Product + Engineering
- **Source requirements:** approved V2.7 frontend business permission design and implementation plan
- **Baseline:** `ba52aaaf`
- **Review triggers:** named below

ADR-0033 and ADR-0035 establish page access, page actions and backend capabilities as separate
decisions. They do not define a code-owned catalog for the business controls inside a page. In the
current implementation, business content visibility is mostly derived from backend capabilities or
ad hoc component logic. That makes routine role authoring expose technical permission keys,
capabilities, APIs, scopes and field profiles, and it cannot express independent visibility for a
create button, an edit Tab, a read-only section, an import panel, an export panel or a custom
approval action.

The V2.7 solution keeps one IAM module, one permission evaluator and one role-authorization write
path. It adds a code-owned UI business-permission catalog and two IAM-owned persistence tables. The
purpose is to control frontend business-control visibility, not to replace server authorization.

## Decision

### 1. Separate four decisions

The system keeps these decisions independent; exact decision names: page access, menu visibility, UI business-operation visibility, backend action execution, object scope and field ceiling.

1. **Page access** — whether a role may enter a published page.
2. **Menu visibility** — whether an entry is shown in navigation; `menu_visible` is display-only.
3. **UI business-operation visibility** — whether a page control (resource, Tab, section or action)
   is rendered.
4. **Backend action execution** — whether a `/v1` request may execute, subject to the existing
   capability, object scope, field ceiling, MFA, SoD and business policies.

Page access, menu visibility, UI business-operation visibility, backend action execution, object scope and field ceiling remain independent decisions. A UI grant is not a capability grant.

### 2. Code-owned catalog and generated whitelist

UI permissions and their operations are declared in code and compiled into a stable, generated
whitelist. Each catalog entry has exactly one owning page code. The database may publish only rows
from this generated whitelist; it must not store or load an API, capability, scope, field profile,
component path, executable expression or script.

The generated database artifact contains less than the code catalog: the ordinary administration
surface shows business labels, permission kind, responsibility, registered operations,
publication state and role usage. Technical diagnostics remain in a separately authorized audit
surface.

### 3. One IAM writer and one role PUT

The IAM module is the only writer of `ui_business_permissions` and `role_ui_permissions`. It owns
the single PermissionProjection and the existing atomic role authorization endpoint remains the single role authorization writer:
`PUT /v1/system/roles/{roleCode}/authorization`. It validates and commits pages, UI operations and
legacy capability replacements in the established transaction order. No second endpoint, role
writer, permission evaluator or page catalog is introduced.

The transaction order is CatalogPublicationLock, role lock, validation, page/UI/capability write,
authorization materialization and audit. A failed update rolls back all of those writes. The existing /v1 capability guards remain in place and are never replaced by UI checks.

### 4. Effective page access

The effective page set is:

```text
effective_pages = published_pages intersect
                  (explicit role_pages union pages owned by explicitly granted UI operations)
```

A page grant adds no UI operation. An operation grant adds no sibling operation. An operation grant
adds no backend capability, object scope or field ceiling. Page grants and operation grants do not
imply parent or sibling pages.

Directories are display-only. A directory checkbox is derived from descendants and is never
persisted as an authorization row. Selecting a directory cannot make a page accessible.

### 5. UI operation semantics

A UI operation is an exact `permission_key + operation_key` pair. Selecting one operation persists
only that pair. It derives the owning page entry described above and has no other authorization
effect. The compiled operation vocabulary includes read, create, update, delete and explicitly
registered custom business actions; unknown operations are rejected.

If a button is visible because the user has the UI operation but the backend capability check
denies the request, the frontend must show an actionable Element Plus error with the server
request_id when available. Hiding a UI control is not a backend authorization control.

### 6. Compatibility and lifecycle

New UI clients send `ui_permissions`. Omitting it preserves existing UI rows during rollout; an
explicit empty list clears them. New UI clients omit legacy `capabilities`, preserving current role
capability rows. Legacy callers that provide capabilities retain the current full validation and
replacement semantics.

Catalog publication is versioned (`catalog_version`), forward-only and fail-closed. Retired source entries become
RETIRED; role selections for removed or unknown entries fail closed and remain reviewable through
audit. Migrations are forward-only and use anonymous classes.

## Alternatives considered

1. **Keep using backend capabilities for all frontend visibility.** Rejected: it cannot represent
   independent business controls, leaks technical authorization concepts to ordinary role authors
   and couples display to server execution.
2. **Let the database define arbitrary permissions and component paths.** Rejected: it creates an
   unreviewed executable surface and a second catalog.
3. **Add a second UI evaluator or role-write endpoint.** Rejected: it creates dual-track
   authorization and makes revocation evidence unreliable.
4. **Persist directory selections as grants.** Rejected: directories are information architecture,
   not authorization selectors.
5. **Make page grants imply operations, or operation grants imply sibling operations.** Rejected:
   it silently expands authority and violates the least-privilege rule.
6. **Replace backend capability guards with UI checks.** Rejected: client-side checks are not
   security boundaries.

## Consequences

- Ordinary role authoring becomes business-labelled and no longer exposes permission keys,
  capabilities, APIs, scope or field profiles.
- Business content can be hidden independently without weakening server-side enforcement.
- Role updates become larger and must be validated against a generated whitelist and catalog
  version.
- A UI operation may grant a page entry without granting the page's read capability; the existing
  capability check still governs API execution and must remain a separate diagnostic.
- The change adds migration and publication maintenance, but does not change payroll algorithms,
  payroll publication, workflow/approval state machines, money handling, employee-account
  relationships or business data.

## Validation

- `backend/tests/Architecture/V27FrontendBusinessPermissionAdrTest.php` asserts this boundary.
- `capability:audit` and `arch:test` remain green.
- `ui-permissions:check` proves generated catalog coverage and deterministic artifacts.
- Contract tests prove OpenAPI, routes, capability guards and generated frontend types move
  together.
- Unit and feature tests prove exact-operation visibility, derived owner-page access, directory
  non-persistence, sibling isolation and fail-closed stale/retired entries.
- A real HTTP + MySQL 8.4 integration test proves page/operation projection and backend denial
  without the required capability.
- A real Playwright closed loop proves one visible operation, one hidden sibling, role grant,
  session projection refresh, user-role assignment and SoD/Toast feedback without mocking the IAM
  projection or assignment write.
- UNEXECUTED checks are NOT RUN; failed checks are FAIL. A focused unit test or mock does not
  replace the required real closed-loop evidence.

## Review triggers

Review this decision if any of the following occurs:

- a UI permission or operation must be created outside the compiled whitelist;
- a page or operation needs to imply a sibling, parent, backend capability, scope or field ceiling;
- a directory wants to become a persisted authorization object;
- a second IAM, permission evaluator, page catalog or role-write path is proposed;
- a `/v1` route loses its capability guard or a UI gate is proposed as a server boundary;
- a role update cannot remain atomic with the required audit record; or
- a change would alter payroll algorithms, workflow/approval state machines, employee-account
  relationships or business data.
