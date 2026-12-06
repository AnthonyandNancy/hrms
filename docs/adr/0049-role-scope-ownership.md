# ADR-0049: Role scope ownership and the retirement of binding-level anchors

- **Status:** Accepted — 2026-12-06
- **Approval:** Direct user implementation confirmation; session-sampled timestamp `2026-12-06T20:20:44+08:00[Asia/Singapore]`. The user also directed: `学习若依后台管理系统的方案，融合到本系统`.
- **Supersedes:** ADR-0048 section 4b (binding-scope configuration on the user-role instance)
- **Amends:** ADR-0046 (assigned-case approval) — the dynamic CASE anchor is no longer HR_ADMIN-only
- **Related:** ADR-0033, ADR-0035, ADR-0036, ADR-0042, ADR-0045, ADR-0047, ADR-0048
- **Implementation plan:** `docs/superpowers/plans/2026-12-06-v27-role-scope-ownership-remediation-implementation-plan.md`
- **Review triggers:** a second scope authoring path, a role-scoped resolver that is not code-owned, a new `anchor_mode`, any feature-level gate that depends on row scope, or a per-role special case inside a dynamic resolver

## Context

The 分配角色 drawer required the operator to configure a **business scope** for every
`BINDING` role before the assignment could be saved. That produced three defects:

1. Assigning a role demanded knowledge of the role's business range, which is role
   definition data, not assignment data.
2. `PUT /v1/users/{id}/role-bindings` is a whole-table replacement, and
   `validateParameters()` required every `BINDING` grant to be supplied exactly once.
   An **unmodified** legacy row therefore failed with
   `BINDING_PARAMETER_REQUIRED` and the operator saw only
   `提交内容未通过校验，请检查标记的字段。`
3. The drawer's five stacked sections and raw `#21` anchor IDs made a simple
   分配角色 flow hard to use.

Measured production facts at the time of this decision: `user_role_anchors` held **0
rows**, while `role_capabilities` held 430 rows of which 137 were `BINDING`; no
`FIXED` row had a concrete `anchor_id`. The binding-level anchor path had never
carried data.

## Decision

Adopt the RuoYi shape and drop the second authoring path.

| Concern | RuoYi | This system (after this ADR) |
| --- | --- | --- |
| User ↔ role | `sys_user_role(user_id, role_id)` | `user_roles` (relation, validity, snapshot version) |
| Scope location | `sys_role.data_scope` + `sys_role_dept` | `role_capabilities.anchor_mode` + `anchor_id` |
| Multiple departments for one role | several `sys_role_dept` rows | several `role_capabilities` rows (`FIXED`, one per anchor id) |
| Dynamic scope | not modelled | `DYNAMIC` + a code-owned resolver key in `DynamicAnchorCatalog` |
| Feature access | permission-string union (`@ss.hasPermi`) | capability grant union (`CapabilityAuthorizer::permits`) |
| Row scope | `DataScopeAspect` SQL | `constrain()` / `allows()` / owning-domain queries |

Concrete changes:

1. `role_capabilities.anchor_mode` is `FIXED` or `DYNAMIC`. `BINDING` is removed
   together with `UserRoleBindingParameterInput`, `user_role_anchors`,
   `UserRole::anchors()`, `RoleAuthorityPlanner`'s `BINDING` branch and the
   `RoleBindingScopeDialog` component.
2. `FIXED` requires a concrete `anchor_id`; there is no scope-less placeholder.
   Several rows for one capability express several anchors.
3. `DYNAMIC` is a whitelist: `assigned_case` (`CASE`) and `assigned_run`
   (`PAYROLL_RUN`). The resolver expands concrete objects from membership.
4. Role assignment sends only `role_code`, validity and reason. `GET
   /v1/users/{id}/role-bindings` returns a read-only `scope` projection.
5. Feature access is decided by the capability grant alone. A dynamic
   declaration with no current objects still opens the feature but yields a row
   with `anchor_id = null`, which can never satisfy an object-level check.
   Deny-by-default is preserved by `constrain()` returning `1 = 0` for an empty
   grant set, by `allows()` checking concrete membership, and by domain queries
   that filter on membership.

## Alternatives considered

- **Keep `BINDING` for compatibility.** Rejected: it is the second authoring
  path, and with 0 rows in production there is nothing to be compatible with.
- **Move scope into a new `role_data_scopes` table.** Rejected: `role_capabilities`
  already carries capability + anchor + field profile; a second table would split
  one authorization fact across two writers.
- **Keep the `taskScoped` functional gate and drop the behaviour change.**
  Rejected by the user in favour of RuoYi semantics: a filtered list endpoint
  must not deny a role that genuinely holds the capability. Row safety is proven
  by the row-scope tests instead.
- **Author scope through the assignment request but default it from the role.**
  Rejected: two sources of truth for one fact.

## Consequences

- The `BINDING_PARAMETER_REQUIRED` failure mode is structurally impossible.
- Role copy requires the source role to have resolved fixed anchors; a role with
  unresolved anchors fails with `CAPABILITY_ANCHOR_ID_REQUIRED` instead of
  silently producing zero authority.
- Seeding throws `ROLE_TEMPLATE_ANCHOR_UNRESOLVED` when no root organization
  exists, rather than writing an anchor-less `FIXED` grant. The installer creates
  the root organization before seeding presets.
- Two observable behaviour changes, both accepted by the user:
  - `RECRUITER` (`workflow.case.read`) and `HR_SPECIALIST`
    (`workflow.case.decide`) can now enter the approval centre. Row visibility is
    unchanged: `CaseQueryService::visibleQuery()` filters by membership.
  - `GET /v1/workflow/templates` is readable by any holder of
    `workflow.case.read`. The endpoint returns template definition metadata
    only (code, name, version, status, node/effect counts), not personal data.
- `DYNAMIC assigned_run` grants follow **capability-specific** membership: being a
  run's preparer does not confer approve or publish.

## Validation

- `AssignedRunAuthorityTest` — capability-specific membership, revocation on
  removal, no cross-user inheritance.
- `FeatureAccessVersusRowScopeTest` — a dynamic declaration permits the feature
  yet still fails `allows()` for a case the user is not a member of.
- `RoleAuthorizationApiTest` — `DYNAMIC` accepted, `BINDING` rejected with
  `CAPABILITY_ANCHOR_MODE_INVALID`, unlisted resolver key and mismatched anchor
  type rejected, concrete id on a dynamic grant rejected.
- `V27UserRoleBindingApiTest` — role-only assignment, role-owned anchors
  materialized, same-role overlap rejected, SoD/last-admin/session/audit intact.
- `V27IamSchemaTest` — `user_role_anchors` absent.
- `ArchTestCommandTest`, `capability:audit`, OpenAPI generate/check/validate/lint.
