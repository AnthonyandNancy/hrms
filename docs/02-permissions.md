# 02 — Permissions and authorization (IAM)

Status: 生产基线（授权引擎已落地并通过门禁）。来源：solution §7 与 §7.11、
plan §4.2/§5.2/§7、ADR-0016、ADR-0018；单公司边界见 ADR-0034；V2.7 资源目录与角色治理见
ADR-0042。

## V2.7 resource catalog and role governance

V2.7 separates the two IAM layers without creating a second source of truth:

- The **Code-owned executable contract** is the compiled whitelist of routes, Vue components, API
  operations, actions, capabilities, anchor types, scope rules and field ceilings. It is the
  executable truth and cannot be widened by a database row.
- The **Database-published runtime metadata** owns known-page publication rows in `iam_pages`,
  page/action publication relations in `iam_page_actions`, Chinese labels, ordering,
  enable/disable state, `menu_visible`, role/user grants and their effective dates.
  `catalog_version` must match the compiled contract. In the V2.7 target schema,
  `authority_bindings.source_binding_key` is required and non-null. Every role-derived/direct
  binding write must supply a stable deterministic source key, and migration/legacy reconciliation
  must preserve it. Neither the catalog version nor the source key is an authorization decision by
  itself.

Page access, menu visibility, action execution, object scope and field ceiling are five independent questions:

- Page access requires a code-registered, active/published page plus an effective page grant.
  `DRAFT/DISABLED/RETIRED` pages deny runtime access; `menu_visible` remains display-only.
  A page grant never grants an action.
- `menu_visible` only controls navigation display. A hidden menu does not block a valid deep link;
  a visible menu does not grant page access.
- An action is executable only when its compiled action key and capability guard match and the
  caller has an effective binding. Publishing a page or action relation never grants a role.
- Scope checks compare the requested object with the binding's actual anchor type and
  **actual anchor_id** on the business date. The fixed anchors remain
  `SELF/MANAGED/ORG_UNIT/ORG_SUBTREE/CASE/PAYROLL_RUN/COMPANY`.
- Field visibility is the code ceiling lowered by the effective binding profile. The only profiles
  are `P0_PUBLIC/P1_INTERNAL/P2_SENSITIVE/P3_RESTRICTED`; a binding cannot raise a ceiling.

An IAM user remains a management actor account. Role assignment changes only authorization rows;
it does not create employee or business data, and an employment link never turns the account into
a self-service subject.

The only protected role is `SUPER_ADMIN`. Only `SUPER_ADMIN` may hold the wildcard, object-level
SoD still applies, and at least one active, login-capable, recoverable SUPER_ADMIN must remain.
`SYSTEM_ADMIN` is a normal editable role template with explicit grants and no wildcard. All other
normal role templates are ordinary editable role templates after first installation. Adding a
page/action never grants it automatically.

A user's role additions, changes and removals commit in one transaction. The legacy
`iam.role.manage`, `iam.menu.manage`, `iam.user.manage` and `iam.binding.manage` codes may appear
only in an explicit migration mapping; they must not authorize new V2.7 write endpoints. Existing
users, authority history, audit evidence and employment links remain intact.

`/me/permissions`, navigation and the administrator preview use one permission projection.

### 按当前待办授权

使用现有角色绑定入口为指定审批账号配置 HR_ADMIN 的「按当前待办授权」。当前启用账号、有效角色和适用默认节点的待办共同决定具体 CASE 权限。有效期按服务器 UTC 日历日计算。固定 CASE 绑定继续指定案例 ID。详见 [ADR-0046](adr/0046-first-install-assigned-case-approval.md)。 已登记的经理审批模板也可复用显式配置的动态 CASE 声明：People 提供有效经理链接，IAM 排除请求人与无效账号并要求唯一候选；真实待办建立后才产生该 CASE 的对象权限。未知模板不适用，经理身份本身不授予决定权限，代理与管理员仍受自审批约束。

## V2.5 management actor and employee subject

V2.5 restores the product to a single-company internal HR administration back office. The
authenticated IAM account is always the management **actor**. An employee is a People business
object and becomes the **subject** only by explicit selection or by derivation from an owning domain
record.

- Management commands never default the subject to the actor's own employment.
- An actor who is also an employee may explicitly select themself; the action remains a management
  action and anti-self-approval is enforced by the owning workflow.
- Page metadata declares `actor_mode` and `subject_mode`:
  - `actor_mode = management | public | integration`;
  - `subject_mode = managed_subject | record | none`.
- A protected route never accepts `actor_mode = public`. Hiding a button is not authorization.
- Employee creation, import and candidate conversion do not create IAM accounts. Account
  provisioning remains an explicit IAM action.
- `iam.session.manage` remains the intrinsic SELF capability for password, session and MFA.
- `EMPLOYEE` is account-only: it grants `iam.session.manage` and page access to `/workspace` and
  `/account`, and no business capability.
- Existing EMPLOYEE business SELF grants are retired by the forward-only
  `2026_11_29_000200_retire_employee_self_service` migration. The migration preserves users,
  employments, role history and audit rows; a mixed management account keeps only its explicitly
  granted management authority and is never upgraded to COMPANY.

This decision is recorded in ADR-0040.

## V2.6 menu display merge and authorization independence

V2.6 changes only the sidebar information architecture:

- The employee movement page (`hr-movements`) and its detail page (`hr-movements-by-id`) are
  displayed under the `员工档案` menu group. Their stable page codes, paths, required capability
  (`lifecycle.case.read`) and action capabilities are unchanged.
- The approval/workflow center (`workflow`) is displayed under `系统管理`; it is not moved into
  the movement group.
- Role templates now declare explicit page-code sets instead of selecting pages by menu group.
  Merging menu groups therefore cannot grant employee pages to a movement-only role, or grant
  movement pages to an employee-read-only role.
- Menu display is never authorization. The server still evaluates `role_pages` and every action
  capability on each request; front-end navigation only filters the display.

This decision is recorded in ADR-0041.

## Model

Authorization is **Capability × Anchor × Field profile**:

- **Capability** — a code-owned action on a resource. The database
  `capabilities` table is a synced read model for UI/FK/audit only; there is no
  create/edit API. Adding a code requires code review, a negative test and
  audit metadata.
- **Anchor** — exactly one of seven data scopes: `SELF`, `MANAGED`, `ORG_UNIT`,
  `ORG_SUBTREE`, `CASE`, `PAYROLL_RUN`, `COMPANY`. There is no `CUSTOM`
  anchor and no `condition_json` or arbitrary SQL predicate. `COMPANY` replaces
  the former `LEGAL_ENTITY` anchor (ADR-0034: one company, no tenant/legal entity).
- **Field profile** — ordered sensitivity `P0_PUBLIC < P1_INTERNAL <
  P2_SENSITIVE < P3_RESTRICTED`. Row scope and field projection are resolved
  from the *same* binding, per row. Profiles never merge across bindings that
  do not cover the row.
- **Roles are capability packages.** A role expands into authority bindings;
  the role code is never an authorization check. There are fourteen code-owned initial templates;
  after first installation they are ordinary editable role templates except for the protected
  `SUPER_ADMIN`. No person or department names may be used as role codes.
- **Deny by default.** A request with no matching binding, a stale
  `auth_version`, a disabled/locked user, an organization outside the binding, or an expired
  binding is denied before any row is returned.
- **Separation of duties is two different controls.** Cumulative risk (for
  example `iam.binding.manage` plus `iam.audit.read`) is allowed with an
  explicit `acknowledge_sod_risk`, reported as `data.warnings`, and audited as
  `security.sod_risk_accepted`. Object-level risk (preparing and approving the
  same payroll run) remains a hard invariant in the owning service.

### Hard-deny precedence

1. authentication and session validity,
2. live enabled user + current `auth_version`,
3. organization/company scope,
4. capability + effective binding dates,
5. anchor target (organisation, case membership, payroll run membership),
6. field-level visibility.

Object-level separation-of-duties checks run inside the owning service after
the object is loaded (for example `ApprovalService::assertSod()`); they are not
capability-set rules and are not bypassed by a wildcard grant.

## Page grants and action buttons

Page visibility is a separate authorization layer from action capability:

- Page access is granted by role page relations. `role_pages` is the current relation; the forward-only V2.7 migration moves its page identity to published `iam_pages` rows. There is no `tenant_id` or `legal_entity_id`; this is a single-company instance (ADR-0034).
- A page is accessible only when the caller has at least one effective role granting a code-registered page that is active/published; the page's `required_capability` is then checked for its read action. `DRAFT/DISABLED/RETIRED` pages deny runtime access; `menu_visible` remains display-only. Page access, `menu_visible`, action execution, object scope and field ceiling remain independent.
- Action endpoints still require their own capability middleware. A page grant never authorizes a write/export/approval API. Publishing an action in `iam_page_actions` does not grant it to any role.
- Every non-GET action button must be declared by `PageActionSpec` and rendered through `Can` or `ActionGate`. The button's `capability` must equal the endpoint's `x-capability`.
- `SUPER_ADMIN` is the only protected, wildcard role. `SYSTEM_ADMIN` is an ordinary editable role template with explicit grants and no wildcard. All normal templates are editable after installation, and `iam:verify-superadmin` still protects the superadmin recovery baseline.
- The role editor has four separate entries: pages, actions, data scope and field profile. Parent menu selection does not implicitly grant child pages, and `menu_visible` is a display flag rather than an authorization selector.

## Seven anchors

| Anchor | Meaning | Resolution | Example capability |
|---|---|---|---|
| `SELF` | the caller's own employment(s) | `PersonEmploymentDirectory::employmentIdsForUser` | `payroll.payslip.read.self` |
| `MANAGED` | employments the caller manages on the business date | `PersonEmploymentDirectory::managedEmploymentIds` | `workflow.case.decide` |
| `ORG_UNIT` | one organization unit | unit id as of the business date | `people.employee.read` |
| `ORG_SUBTREE` | an organization subtree | closure/as-of descendant ids | `org.tree.read` |
| `CASE` | one workflow case the user belongs to | `CaseMembershipDirectory::isMember` | `workflow.case.decide` |
| `PAYROLL_RUN` | one payroll run the user participates in | `PayrollRunMembershipDirectory::isMember` | `payroll.run.approve` |
| `COMPANY` | the whole single-company instance | no id required; company profile | `iam.user.manage` |

IAM depends only on narrow ports in `App\Shared\Authorization\Contracts`:
`PersonEmploymentDirectory`, `OrganizationScopeDirectory`,
`CaseMembershipDirectory`, `PayrollRunMembershipDirectory`. It never imports
People, Organization, Workflow or Payroll models/services. Test fakes live in
`tests/Fakes`.

## Capability catalog

All codes are owned by `App\Modules\IAM\Authorization\CapabilityCatalog`.

| Capability | Resource | Anchors | Max field profile | Risk |
|---|---|---|---|---|
| `iam.user.read` | user | SELF, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `iam.user.manage` | user | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | critical |
| `iam.role.manage` | role | COMPANY | P1_INTERNAL | critical |
| `iam.binding.manage` | authority_binding | COMPANY | P1_INTERNAL | critical |
| `iam.session.manage` | session | SELF | P0_PUBLIC | low (intrinsic, non-delegable) |
| `iam.audit.read` | auth_event | COMPANY | P2_SENSITIVE | high |
| `org.unit.read` | org_unit | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `org.unit.manage` | org_unit | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `org.tree.read` | org_tree | ORG_UNIT, ORG_SUBTREE, COMPANY | P0_PUBLIC | low |
| `people.employee.read` | employee | all seven | P2_SENSITIVE | high |
| `people.employee.manage` | employee | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `people.employee.archive` | employee | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `people.employee.restore` | employee | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | medium |
| `people.assignment.manage` | assignment | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `people.contract.read` | contract | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `people.contract.manage` | contract | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `people.contract.delete` | contract | COMPANY | P2_SENSITIVE | high |
| `people.contract.restore` | contract | COMPANY | P2_SENSITIVE | medium |
| `workflow.case.read` | case | SELF, MANAGED, CASE, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `workflow.case.create` | case | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `workflow.case.decide` | case | CASE, MANAGED | P1_INTERNAL | high |
| `workflow.case.admin` | case | CASE, COMPANY | P2_SENSITIVE | critical |
| `time.attendance.read` | attendance_day | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `time.attendance.manage` | attendance_day | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `time.punch.import` | punch_record | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `time.attendance.correct.request` | attendance_correction | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `time.calendar.read` | company_calendar | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | low |
| `time.shift.read` | shift_template | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | low |
| `time.leave.read` | leave_account | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `time.leave.request` | leave_request | SELF | P0_PUBLIC | low |
| `time.leave.admin` | leave_account | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `time.leave.request.cancel` | leave_request | SELF | P0_PUBLIC | low |
| `time.leave.ledger.read` | leave_ledger | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `payroll.run.read` | payroll_run | PAYROLL_RUN, COMPANY | P2_SENSITIVE | high |
| `payroll.run.prepare` | payroll_run | PAYROLL_RUN, COMPANY | P2_SENSITIVE | critical |
| `payroll.run.review` | payroll_run | PAYROLL_RUN, COMPANY | P2_SENSITIVE | critical |
| `payroll.run.approve` | payroll_run | PAYROLL_RUN, COMPANY | P2_SENSITIVE | critical |
| `payroll.run.publish` | payroll_run | PAYROLL_RUN, COMPANY | P2_SENSITIVE | critical |
| `payroll.payslip.read` | payslip | SELF, PAYROLL_RUN, COMPANY | P3_RESTRICTED | high |
| `payroll.payslip.read.self` | payslip | SELF | P3_RESTRICTED | medium |
| `payroll.export` | payroll_run | PAYROLL_RUN, COMPANY | P3_RESTRICTED | critical |
| `talent.recruitment.manage` | recruitment | ORG_UNIT, ORG_SUBTREE, CASE, COMPANY | P2_SENSITIVE | high |
| `talent.performance.manage` | performance | MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `talent.training.manage` | training | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `engagement.notice.read` | notice | SELF, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | low |
| `engagement.notice.manage` | notice | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `reporting.dashboard.read` | dashboard | SELF, MANAGED, ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | medium |
| `reporting.export` | report | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `platform.import.job.manage` | import_job | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `people.employee.import` | employee | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `org.unit.import` | org_unit | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `org.position.import` | position | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `people.contract.import` | contract | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `time.attendance.import` | attendance_day | ORG_UNIT, ORG_SUBTREE, COMPANY | P1_INTERNAL | high |
| `time.leave.import` | leave_request | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |
| `payroll.compensation.import` | employee_compensation | COMPANY | P3_RESTRICTED | critical |
| `benefit.import` | benefit_plan | ORG_UNIT, ORG_SUBTREE, COMPANY | P2_SENSITIVE | high |

Import is a two-layer capability: the generic import-job capability owns upload/preview/commit and
history, while the owning domain import capability is rechecked by the handler at execution. The
candidate import path reuses the existing `recruitment.candidate.import`; the raw punch import path
continues to use `time.punch.import`. No import capability accepts a SELF anchor, and no import
creates IAM accounts or mutates published payroll.


`iam.session.manage` is intrinsic account security: middleware grants it only
when the request has a live server-side session. It covers the caller's own
password, sessions and MFA only. It is not issued by any role and cannot be
delegated; it is not a business self-service grant.

## Fifteen role templates

| Template | Purpose | Representative anchors |
|---|---|---|
| `SUPER_ADMIN` | the only protected recovery role; sole wildcard holder; at least one active, login-capable member must remain | COMPANY |
| `SYSTEM_ADMIN` | 普通可编辑模板；仅显式授权（`no wildcard`），受复核与 SoD 风险确认约束 | COMPANY |
| `HR_ADMIN` | people, contracts, organization and HR case execution | COMPANY |
| `ONBOARDING_CLERK` | employee onboarding and basic employee records | COMPANY |
| `HR_SPECIALIST` | day-to-day employee, assignment, contract work | ORG_SUBTREE |
| `RECRUITER` | recruitment pipeline and candidate cases | ORG_SUBTREE, CASE |
| `PAYROLL_SPECIALIST` | prepare payroll only; approval/publication are separate | PAYROLL_RUN, COMPANY |
| `PAYROLL_APPROVER` | review/approve payroll within assigned runs | PAYROLL_RUN, COMPANY |
| `ATTENDANCE_SPECIALIST` | attendance correction and leave administration | ORG_SUBTREE |
| `LINE_MANAGER` | team approvals and team visibility | MANAGED |
| `EMPLOYEE` | account security only; grants no employee self-service business capability | SELF (account security) |
| `AUDITOR` | read-only audit evidence and organization context | COMPANY |
| `TRAINING_ADMIN` | training plans, sessions and enrollment administration | COMPANY |
| `BENEFITS_ADMIN` | benefit plans and enrollment administration | COMPANY |
| `REPORT_VIEWER` | read-only reports within granted organization scope | ORG_SUBTREE |

`iam:seed-role-presets` anchors `ORG_SUBTREE` template grants to the root organization; deployed roles are not automatically rewritten by seeding, so an administrator must reauthorize them for the target organization through the existing role authorization API.

Role assignments must supply every required anchor id
(`binding_anchors.<ANCHOR>`); `COMPANY` requires no anchor id and no request header. Codes must match `^[A-Z][A-Z0-9_]{2,63}$`.

## Field profiles

| Profile | Behaviour |
|---|---|
| `P0_PUBLIC` | returned as-is; filterable; exportable |
| `P1_INTERNAL` | masked in output; filterable; export only with an export capability |
| `P2_SENSITIVE` | masked; **not filterable or sortable** (±422 `FIELD_NOT_FILTERABLE`); export only with an export capability |
| `P3_RESTRICTED` | never in API output, filters, sorts, logs or exports (`FIELD_NOT_VISIBLE`) |

`FieldSet::mask()` removes hidden keys first, so a P3 key can never be
serialised. Filtering/sorting uses only the declared filterable set; there is
no post-filtering after pagination. Returning P2/P3 data emits a
`sensitive_field_access` audit event containing field names only.

## Sessions, CSRF and revocation

- Server-side sessions; only SHA-256 hashes of the 32-byte bearer token and
  CSRF token are stored. HttpOnly, Secure (config-driven), SameSite=Lax cookie.
- Standard: 30-minute idle, 12-hour absolute. Privileged: 15-minute idle,
  8-hour absolute.
- `X-CSRF-Token` is required for every mutating request; missing/invalid is
  `419 CSRF_FAILED`.
- Every request re-checks `auth_version`. Role change, binding change,
  password change and offboarding increment it; the next request gets `401`
  and the session is revoked.

## MFA and break-glass

- TOTP is dependency-free RFC 6238 (HMAC-SHA1, 30 s step, ±1 window) and is
  covered by the official Appendix B vectors. Secrets are encrypted at rest.
- WebAuthn registration/assertion challenge verification checks type,
  challenge, origin and `rpIdHash`; signature success is not faked.
- SMS/email are rejected as second factors.
- **MFA is disabled by default** (`IAM_MFA_ENABLED=false`, ADR-0018):
  username + password is sufficient, including for `SYSTEM_ADMIN`. Login rate
  limiting, lockout, `auth_version` invalidation and the capability gate still
  apply. Set `IAM_MFA_ENABLED=true` to restore the controls below.
- When enabled: privileged users and P2/P3 holders must enrol MFA
  or receive `403 MFA_REQUIRED`. High-risk mutations (user/role/binding
  changes, break-glass, payroll export) require a fresh `mfa.step-up` within
  15 minutes (`403 MFA_STEP_UP_REQUIRED`).
- Break-glass requires a requester, a distinct active approver, a reason of at
  least 10 characters and MFA enrollment. Grants last 30 minutes, are revocable
  by either party, emit `security.break_glass.activated` audit + outbox events
  and expire automatically. `SUPER_ADMIN` is the only wildcard holder under
  `COMPANY`/`P3_RESTRICTED`. Additional emergency elevation may be time-boxed
  by `iam:bind-role`, but at least one active, login-capable, recoverable
  `SUPER_ADMIN` must remain; no additional unreviewed permanent super
  administrator exists.

## Negative test matrix

`backend/tests/Authorization/endpoint_matrix.php` is the machine-readable
matrix. Every protected endpoint has at least: unauthenticated, no capability,
wrong anchor, field denial. High-risk endpoints additionally cover cross-legal-
entity, old auth version, IDOR, CSRF and SOD.

| Class | Expected result |
|---|---|
| unauthenticated | `401 UNAUTHENTICATED` |
| no capability | `403 FORBIDDEN` / `CAPABILITY_DENIED` |
| wrong anchor / cross entity | `403 FORBIDDEN` or `404` when the target must not be disclosed |
| P2/P3 filter or sort | `422 VALIDATION_FAILED` / `FIELD_NOT_FILTERABLE` |
| P3 serialisation attempt | field absent; `FIELD_NOT_VISIBLE` for explicit request |
| MFA missing / stale (only when `IAM_MFA_ENABLED=true`) | `403 MFA_REQUIRED` / `403 MFA_STEP_UP_REQUIRED` |
| CSRF missing/invalid | `419 CSRF_FAILED` |
| stale `auth_version` / revoked session | `401 UNAUTHENTICATED` |
| unacknowledged cumulative SOD risk | `422 VALIDATION_FAILED` / `SOD_RISK_NOT_ACKNOWLEDGED` |
| object-level SOD conflict | `409 CONFLICT` / `SOD_CONFLICT` |
| rate limit | `429 RATE_LIMITED` |

## Commands

```bash
php artisan iam:sync-capabilities   # code catalog + 10 role templates -> read models
php artisan iam:seed-demo           # requires DEMO_SEED_PASSWORD >= 12 chars
php artisan iam:reap-sessions
php artisan iam:access-review --quarter=2026-Q4
php artisan hrms:install --legal-entity-code=ACME-CN ...  # production baseline
php artisan iam:verify-mfa-enrollment
```

`iam:access-review` prints one JSON object. Cumulative and object-level risk
rows are under `sod_risks`, each shaped as
`{principal_id, capabilities: [code, code], kind}`; the key is not
`sod_conflicts`.

## Separation of duties

- **Cumulative** risk (for example `iam.binding.manage` plus
  `iam.audit.read`) is a job-design signal. Granting it requires
  `acknowledge_sod_risk: true`, returns `data.warnings`, writes
  `security.sod_risk_accepted`, and appears in the quarterly access review.
- **Object-level** risk (preparing and approving the same payroll run) is a
  hard invariant enforced by `ApprovalService`, `BreakGlassService` and
  `ReopenService` (409 `SOD_CONFLICT`). A wildcard grant never bypasses it.
