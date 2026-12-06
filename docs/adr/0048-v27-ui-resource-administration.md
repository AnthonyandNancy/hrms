# ADR-0048: V2.7 UI resource administration and role-tree projection

- **Status:** Accepted — 2026-12-05
- **Approval:** Direct user implementation confirmation; session-sampled timestamp `2026-12-05T22:31:29+08:00[Asia/Singapore]`; scope Task 0–7, based on local commit `c9cefc4b` or a later commit containing it.
- **Amends:** ADR-0047 sections 4–6 (effective page access, UI operation semantics, and compatibility/lifecycle)
- **Related:** ADR-0033, ADR-0035, ADR-0036, ADR-0042, ADR-0045
- **Implementation plan:** `docs/superpowers/plans/2026-12-05-v27-page-permission-remediation-implementation-plan.md`
- **Baseline:** audit baseline `6bf2dd35243d5fdcbf76cc517b2dac001fa88917`; Task 0 worktree HEAD `c9cefc4bf9da20171c7c49269155c6200a9581f1`
- **Review triggers:** a second role-authorization writer or evaluator, a database-defined executable permission, a change to parent/child projection or directory identity, a new menu merge, or a change to the published-catalog revocation lifecycle

The original user directive is the approval provenance, verbatim:

> 请在 D:/code/ai/factoryHR 执行 V2.7「页面与权限」修订。本指令即为实施确认。以本地提交 c9cefc4b 或包含它的后续提交为基线，按 Superpowers 的 executing-plans 流程从 Task 0 执行到 Task 7。

This directive confirms implementation of Tasks 0–7; it does not record separate organizational sign-offs. Task 0 accepts the decisions only, without implementing Tasks 1–7.

## Context

ADR-0033, ADR-0035, ADR-0036, ADR-0042 and ADR-0047 establish a code-owned page/action contract, one IAM projection and independent page, menu, action, scope and field decisions. The V2.7 remediation keeps those boundaries but closes the administration gaps found in the first-launch audit:

- the page-management surface needs a stable node identity, a child list route and dialog-based CRUD for the registered UI resources owned by that node;
- role authoring needs to show the current published tree, batch-select a complete branch and preserve exact operation choices when the role is reopened;
- hidden detail pages need an explicit entry relationship to their owning list page;
- the `system-pages` and `system-permissions` surfaces share one display menu without becoming one authorization grant; and
- removing or restoring a catalog item must not silently regrant a role or reactivate an administrator's retired selection.

The existing API has one canonical role authorization route: `GET` and `PUT /v1/roles/{id}/authorization`. The decision below aligns the UI and implementation plan with that actual route and its OpenAPI contract. It does not introduce the different `/v1/system/roles/{roleCode}/authorization` path mentioned by earlier design material.

V2.7 remains the management back office. It does not restore employee self-service, add tenant/SaaS control, force MFA, add an external authorization service, or change payroll algorithms, payroll publication, workflow/approval state machines, money handling or business data.

## Decision

### 1. Code-owned identities and one authorization path

1. The compiled page, route, component, API, action, capability, scope and field-ceiling whitelist remains the executable contract. Database publication can select and label only entries from that whitelist; it cannot invent a page, component, URL, capability, operation, predicate or script.
2. A page keeps one stable `page_code`. A UI operation is the exact pair `permission_key + operation_key`. An operation grant is persisted only as that pair and does not grant a sibling operation, a parent page, a backend capability, an object scope or a field ceiling.
3. Page access, `menu_visible`, UI business-operation visibility, backend action execution, object scope and field ceiling remain independent decisions. A client-side `Can`/`ActionGate`/`CapabilityGate` is a display aid and never replaces the server-side `/v1` capability guard.
4. IAM remains the only writer of role authorization. The role workbench reads and writes the existing canonical route `GET`/`PUT /v1/roles/{id}/authorization`; no second role endpoint, evaluator, page catalog or write path is added. The PUT remains the atomic save for explicit `pages`, exact `ui_permissions` and, where supplied by the technical capability editor, the existing capability payload.
5. The published catalog revision and role version are part of the save snapshot. The write takes the ADR-0045 order: catalog publication lock, role lock, current-version validation, target validation, page/UI/capability replacement, authorization materialization and audit. A conflict or validation error writes nothing.

### 2. Page identity, list route and node administration

1. The page-management workspace uses the stable page identity, not a display label or query string. The node permission list is `/system/pages/:pageCode/permissions`, named `system-page-ui-permissions`, and is a child of `system-pages`. It inherits the parent page identity and sidebar location while receiving the selected `pageCode` as an explicit route prop. A direct link, refresh and browser back return to the same node and preserve the parent list's search, expansion, pagination and focus context.
2. The node list is a fixed `DataTable` with the registered UI permission's Chinese name, business description, configured operations, publication state and role-usage count. The permission name opens a read-only detail dialog. New, edit and delete are separate `FormDialog` flows using `BusinessForm` and `BusinessField`; each write submits one full item snapshot and returns field errors beside the field and a Chinese toast for request errors.
3. Ordinary role and page authoring shows business names, operation labels, state and impact. It does not expose API paths, capability codes, scope expressions, field profiles or executable component paths. Technical relationships remain in the explicitly authorized technical permission surface, reached from permission administration rather than the page-management row.
4. Every known `DIRECTORY` has a stable code-owned catalog template for `显示目录入口`: permission key `nav.directory.entry.` followed by the lower-case hexadecimal SHA-256 of its `page_code`, operation `read`. This is an exact internal UI operation. A directory is still an information-architecture node, so a directory checkbox is not itself a persisted authorization row. The synthetic entry remains in the complete branch target and menu projection but is not rendered as a selectable role-tree node. Other real directory controls may be registered and persisted as their own exact operation pairs.
4a. Administrators may create `origin=CUSTOM` UI permission items for one node. A custom pair is stable `permission_key + operation_key`, participates in role authorization and session UI projection, and is excluded from the compiled whitelist and catalog-sync retirement. It never creates a capability, API, object scope or field ceiling. A custom item controls a UI surface only after frontend code consumes that exact pair; the administration UI marks it as requiring a consumer.
4b. **Superseded by ADR-0049.** Role assignment remains a separate interaction, but scope now belongs to the role definition, and the `BINDING` binding-level anchor mode has been removed. Role assignment selects only a role and a validity window; the drawer shows the role's scope read-only. See `docs/adr/0049-role-scope-ownership.md`.

### 3. Published parent/child projection and entry rules

1. The role tree is built from the current published catalog revision, using registered `parent_code`, `detail_of`, node type and `logical_menu_code`. The tree is a projection of grantable targets, not a second permission vocabulary. A node's grantable range consists of its own registered exact targets and the current published descendants in that branch.
2. Selecting a parent is a batch operation over that complete current range. It expands against the current published tree at edit time and saves the resulting explicit page keys and exact UI operation pairs. It does not save an inheritance rule, a directory row or an opaque “all descendants” flag.
3. Selecting a child adds only the child's range. The parent and ancestors show an entry brought in by a descendant (`入口由下级带入`) when applicable; that derived entry is not an additional direct grant. A parent never grants its own unrelated operation, a sibling operation or a sibling page.
4. A hidden detail page is registered under its `detail_of` list page. A detail entry or detail operation can bring in the owning list page entry so an authorized user can reach the detail deep link, while the detail's own operation choices remain exact. A detail route remains a detail route under ADR-0035 and does not become a new menu item.
5. `system-pages` and `system-permissions` may share the display menu `页面与权限`. The merged menu is display-only: selecting or showing one side never grants the other side. Each page keeps its own `page_code`, page grant, UI operations and backend capabilities. Cross-directory nodes remain under their actual published parent.
6. Checked, mixed, unchecked and disabled states are calculated from the direct exact selections and the current grantable range. Search and collapse change presentation only. Clearing a mixed node removes the complete branch range, including targets hidden by the current filter; it preserves other branches and explicitly selected entries outside that range. Retired or paused selections remain visible for review and are not silently converted into active grants.

### 4. Exact role save and final contract

1. The canonical `GET /v1/roles/{id}/authorization` response is the role authorization snapshot: role code, role version, catalog version, explicit page keys, page details, existing capability grants and the complete exact `ui_permissions` selection. An unselected dimension is represented by an empty array.
2. The final V2.7 contract requires `expected_version`, `catalog_version`, `pages` and `ui_permissions` on every `PUT /v1/roles/{id}/authorization`. An explicit empty `pages` or `ui_permissions` array clears that dimension. There is no omission-preserves-selection exception for `ui_permissions`: all callers, including legacy callers, must be synchronized to the final contract or fail validation with 422. Only `capabilities` remains optional: the business-permission editor omits it to preserve current technical grants, and the technical capability editor sends the current complete page/UI selection plus its capability payload.
3. The server validates every page key and exact operation against the same published compiled whitelist used by the projection. It computes ancestor/menu entries for the session projection after the explicit write. It never expands an operation into a capability, scope, field ceiling or sibling operation.
4. The same role PUT records the versioned authorization audit and re-materializes affected user authority in one transaction. Role copy uses the same validated exact UI selections in the new draft; it does not copy memberships or introduce a separate writer.

### 5. Catalog templates, publication and revoke/restore

1. Source registration supplies stable identity, node ownership, parent/detail relationship, default Chinese labels, operation labels, order and the real consumer. Generated TypeScript/PHP/JSON/SQL artifacts are checked as one deterministic whitelist. The database may publish, label, reorder, hide, disable or retire known entries only.
2. `catalog_version` advances only for a publication change. `iam:sync-catalog --dry-run` reports additions, retirements and restorations. Repeated synchronization preserves administrator metadata and an explicit retirement; it does not overwrite a deliberate disablement with `ACTIVE` merely because the source entry still exists.
3. Before removing a configured operation, the page-admin flow previews the exact Chinese operation names, affected roles and `impact_hash`. The confirmed removal, role-selection revocation, role-version updates and audit record commit under the publication lock and one transaction. A restored source entry is a candidate for configuration and reauthorization; restoration does not regrant roles automatically.
4. Unknown, stale, retired or cross-node selections fail closed and remain reviewable in audit. The next session projection and the next API request enforce the revocation; a cached UI state cannot keep a revoked operation executable.

## Alternatives considered

1. **Persist a directory checkbox or parent inheritance rule.** Rejected: directories are information architecture, and a moving catalog would silently widen or narrow a role. The saved value must be the exact page and operation set expanded from the current published tree.
2. **Make a page grant imply its operations or make an operation imply backend capability.** Rejected: entry, UI visibility and server execution are separate least-privilege decisions.
3. **Add a second role-authorization endpoint for the new tree.** Rejected: the actual `/v1/roles/{id}/authorization` route is already the atomic writer and must remain the single path.
4. **Let catalog synchronization reactivate retired administrator choices.** Rejected: publication and role authorization have different ownership; restoration requires review and an explicit regrant.
5. **Keep the old split page and capability writes or an omitted UI selection as the daily UI path.** Rejected: one role PUT with the complete required page/UI snapshot is the final contract for all callers; callers that omit `ui_permissions` must be updated or receive 422.

## Consequences

- Node administration has a direct, refreshable list and one-item dialogs, while role authoring can batch-select a visible branch without losing exact choices.
- Parent state, ancestor entries, hidden details and merged menus require a complete published-tree projection and deterministic generated artifacts.
- A directory may expose registered business controls without turning its display grouping into an authorization selector.
- Revocation is more explicit and auditable. Administrators must review the impact preview and reauthorize a restored item.
- The canonical role route remains capability guarded and atomic. The decision does not grant access to an API for a user who has only a UI operation.
- Implementation and closure evidence must distinguish focused tests from real HTTP/MySQL/browser evidence. Unexecuted checks are `NOT RUN`; failed baseline checks remain `FAIL` until their underlying issue is repaired and rechecked.

## Validation

- The affected role/page API, catalog, projection, concurrency, install and role-binding tests cover exact read/write snapshots, empty-array clearing, parent/child projection, detail entry, merged-menu isolation, retirement and restoration.
- Contract checks verify that `/v1/roles/{id}/authorization` remains registered, capability guarded and described by OpenAPI; generated page/action/UI-permission artifacts remain deterministic.
- A real MySQL 8.4 HTTP loop must prove publication locking, version conflict, atomic revoke/audit and next-request denial. A real Playwright loop must prove list entry, dialogs, role-tree selection, half-selected clearing, role binding and session projection refresh without mocking IAM writes.
- Task 0 records the accepted design and baseline in `evidence/v27-page-permission-remediation/README.md`. The baseline includes the existing `arch:test` Workflow → Payroll model import violation and six repository PHPStan diagnostics; both are implementation gates to re-run after the relevant fixes.

## Review triggers

Review this ADR if a second IAM, permission evaluator, page catalog or role writer is proposed; a directory checkbox is made a persisted grant; a parent or operation is made to imply a sibling, backend capability, scope or field ceiling; a merged menu is used as an authorization selector; catalog synchronization can restore a retired role choice; or the canonical route `/v1/roles/{id}/authorization` cannot remain the one atomic role-authorization writer.
