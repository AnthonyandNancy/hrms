# V2.7 IAM migration release checklist

## 2026-12-02 scoped V2.7 remediation delivery

**Code-level disposition: COMPLETE for the scoped Steps 1–8 on `v27-iam-remediation` code HEAD `4da1c002`.**

Delivered in this isolated branch:

- granular IAM page/action/capability ownership and generated contract artifacts;
- real HTTP role-binding replacement, role lifecycle/member changes and user lifecycle endpoints;
- strict `YYYY-MM-DD` IAM date validation and legacy IAM/leave write retirement with `410 LEGACY_WRITE_RETIRED`;
- four scoped CSV exports for contracts, organization, positions and recruitment requisitions;
- 38 real business page-action promotions and a forward-only migration replacing retired broad capabilities;
- frontend business action gates, strict-date role/user drawers and role-member management.

Affected verification is recorded in `implementation-result.md`: backend 498 tests / 28,189 assertions PASS; frontend 24 files / 250 tests PASS; generated contract, typecheck, lint, Pint, PHPStan, capability audit, architecture and OpenAPI validation checks have the dispositions documented there. The known excluded migration test and out-of-scope failures are explicitly listed, not reported as PASS.

**This does not change the production release decision below.** DATE shadow cutover, source backup/restore, R08 reconciliation, MySQL 8.4 RR/lock evidence, E01–E32, full Playwright and `iam:migrate-v27 --apply` remain **BLOCKED / NOT RUN**. The guarded apply command was exercised only against transient in-memory SQLite and remained fail-closed.

## Release decision

**Current decision: NO-GO / BLOCKED.** The delivered Step 16 slice is read-only inventory with an intentionally disabled `--apply`; it is not a migration implementation and cannot be used to cut over any environment. Do not run `iam:migrate-v27 --apply` in production, staging, a shared development DB, or any persistent DB. Production apply was not run and is forbidden by the task.

## R01–R09 change gates

| Gate | GO evidence required | Current disposition |
|---|---|---|
| R01 Target identity/state/write freeze | Independently reviewed driver/database/schema fingerprint; exact migration batch/pending list; two-person backup confirmation; application, workers, scheduler, imports, outbox and domain writers frozen | **BLOCKED.** Read-only planner reports a best-effort identity/count fingerprint, migration list and maintenance/config indications; no out-of-band queue/write-stop evidence or strong DB identity token. |
| R02 Backup/baseline | Encrypted/restricted complete backup; restore trial; IAM/table row counts; user/link/actor/audit and key business aggregates; source hash and authorization baseline retained | **BLOCKED — not implemented, NOT RUN.** |
| R03 Approved mappings | Owner-reviewed Step 3 old-code → exact new-code/page/action/scope/field mapping, ambiguity and unknown row rejection; evidence for every legacy row class | **BLOCKED.** No authoritative Step 3 map exists at baseline. `migration-map.csv` rows here are candidate inventory only (`REVIEW_REQUIRED`) and are rejected as apply authorization. |
| R04 Role conversion | Ordinary roles editable and preserved; protected `SUPER_ADMIN`; no wildcard `SYSTEM_ADMIN`; reviewed explicit IAM grant conversion; no default employee role | **BLOCKED — write planner/executor not implemented, NOT RUN.** |
| R05 Relationship rebuild | Transactional, forward-only table/service changes; preserve user IDs, employment links, audit and history; rebuild page/capability/role/anchor/binding relations; multi-anchor proof | **BLOCKED — not implemented, NOT RUN.** |
| R06 Cross-domain reference integrity | Owner-produced complete Workflow/Case, Lifecycle task and Engagement notice reference inventory; approved substitutions or operator disposition; unknown references stop cutover; frozen snapshots preserved | **PARTIAL inventory implementation.** Owner readers for Workflow `role_code` JSON, Lifecycle `assignee_role`, and Notice `role_codes` exist and are read-only. Unknown historical values are blockers. Seed labels `HR`/`IT`/`PAYROLL` are code-confirmed opaque assignee labels, not IAM role references. No remapping or history rewrite is implemented. |
| R07 Publication/security epoch | Atomic catalog revision, replayed auth generation/cache invalidation, session revocation, recovery-superadmin positive verification and authorization negatives | **BLOCKED — not implemented, NOT RUN.** |
| R08 Reconciliation | On a disposable source backup copy, run V2.7 targeted acceptance; compare employee, contract, payroll run/slip, approvals, audit counts/hashes and all integer-cent totals before/after | **NOT RUN.** Only per-test `:memory:` SQLite inventory tests ran. They are not a representative source copy or business reconciliation. |
| R09 Restore/service recovery | Restore code/schema/data/catalog together; tested rollback/forward-fix criteria; resume writers/queues; monitor 403s, pending work, payroll reports and queue lag with owners | **BLOCKED — NOT RUN.** |

## Release acceptance E01–E32

Every item below is required to be dispositioned with real evidence before GO. For this migration-only partial run all are `NOT RUN`; no PASS is inferred from prior-step results, a unit test, a command help screen or the repository's older acceptance report.

| ID | Release acceptance evidence required | Current status |
|---|---|---|
| E01 | Empty-install, one protected SUPER_ADMIN, no demo/business data | NOT RUN |
| E02 | **重复安装、同步能力：**不复制账号/角色、不重置密码、不覆盖普通角色与自定义菜单。 Source: `FactoryHR_V2.7权限等专项整改包.zip` → `FactoryHR_V2.7/03_逐模块施工计划_全系统闭环验收.md`, line 72. | NOT RUN |
| E03 | Role mutation and user assignment lifecycle / revocation | NOT RUN |
| E04 | Organization/module authority after upgrade | NOT RUN |
| E05 | Employee identity/management scope survives unchanged | NOT RUN |
| E06 | Existing employment/user links and historical temporal relationships survive | NOT RUN |
| E07 | Workflow assignee and pending approval continuity; unknown code blocks | NOT RUN |
| E08 | Workflow snapshot and decision/actor history are immutable and preserved | NOT RUN |
| E09 | Lifecycle templates/tasks/assignees and old task history preserved | NOT RUN |
| E10 | Notice audience resolution and published recipient snapshots preserved | NOT RUN |
| E11 | Authentication/session credentials retained by policy without session replay | NOT RUN |
| E12 | Password/MFA/recovery-factor and active-superadmin path verified | NOT RUN |
| E13 | Fine-grained page/action contract mappings verified against owner API routes | NOT RUN |
| E14 | Unknown/ambiguous legacy capability codes reject before writes | NOT RUN |
| E15 | Multi-anchor grant uniqueness survives the new schema | NOT RUN |
| E16 | Field ceilings and anchor scopes do not widen | NOT RUN |
| E17 | Wildcard restriction and SYSTEM_ADMIN explicit-grant review | NOT RUN |
| E18 | No automatic EMPLOYEE role grants to newly provisioned users | NOT RUN |
| E19 | IAM/page/capability catalog revision and generated digest consistency | NOT RUN |
| E20 | auth_version bump, cache invalidation, old-session rejection | NOT RUN |
| E21 | Authorization/audit history rows and referenced actors retained | NOT RUN |
| E22 | Payroll run and employee counts preserved | NOT RUN |
| E23 | Published payslip/line history immutable and counts preserved | NOT RUN |
| E24 | Gross/tax/deductions/net/employer cost integer-cent totals/hash match | NOT RUN |
| E25 | Contract/version and employment-document references preserved | NOT RUN |
| E26 | Cross-anchor/cross-role denial and least privilege smoke tests | NOT RUN |
| E27 | Async queue/scheduler/outbox resumed without missed or duplicate effects | NOT RUN |
| E28 | Application and all registered commands/contracts resolve after deployment | NOT RUN |
| E29 | Backup restore trial reproduces source manifest and IAM history | NOT RUN |
| E30 | Disposable-copy rehearsal repeats with the same reviewed mapping digest | NOT RUN |
| E31 | **四个管理入口多尺寸截图，展开树、长文案、空态、错误态：**左 Label 右组件、表格不挤成单字、固定操作列、弹窗 24px、控件 36px、页面不横溢；运行浏览器测量而非只截图。详细：表头/单元格正常水平文字；页面名最小 180px、角色名最小 160px；固定操作列不遮盖正文；表格必要时内部横滚；工具栏空槽不留额外行；标准 SearchPanel；权限树在独立抽屉内部滚动且关闭时无残留；截图 1440×900、1920×1080、窄屏至少 1280×720 并额外检查 1024 宽；page padding、同列对齐、控件高度按 V2.6 标准测量；禁止截图裁剪掩盖问题；运行真实 Playwright `test`，不能以 `--list` 代替。Source: `FactoryHR_V2.7权限等专项整改包.zip` → `FactoryHR_V2.7/03_逐模块施工计划_全系统闭环验收.md`, lines 101, 104. | NOT RUN |
| E32 | **普通权限管理人员调用旧 API、CLI/Web 写路径及伪造 page_code：**旧路径收口或拒绝；任何路径不能绕过新鉴权；用户预览与实际一致。Source: `FactoryHR_V2.7权限等专项整改包.zip` → `FactoryHR_V2.7/03_逐模块施工计划_全系统闭环验收.md`, line 102. | NOT RUN |

## 21-module real-data matrix

Full 21-module, real-data acceptance is **NOT RUN**. Before GO, each owning module must attach source/copy row counts and permitted key aggregates/hashes, read/write behavior checks after IAM cutover, authorization-negative evidence, downstream assertions, and owner approval. Module identifiers are from the established V2.3 scope; no evidence is claimed here.

| # | Module (V2.3 M01–M21 identifier) | Status | Required evidence owner |
|---:|---|---|---|
| 1 (M01) | Identity / Self-service | NOT RUN | IAM owner |
| 2 (M02) | Dashboard | NOT RUN | Reporting owner |
| 3 (M03) | Reporting | NOT RUN | Reporting owner |
| 4 (M04) | Employee records | NOT RUN | People owner |
| 5 (M05) | Organization | NOT RUN | Organization owner |
| 6 (M06) | Positions | NOT RUN | Organization owner |
| 7 (M07) | Lifecycle | NOT RUN | Lifecycle owner |
| 8 (M08) | Contracts | NOT RUN | People/Lifecycle owners |
| 9 (M09) | Attendance | NOT RUN | Time owner |
| 10 (M10) | Leave | NOT RUN | Time owner |
| 11 (M11) | Overtime | NOT RUN | Time owner |
| 12 (M12) | Travel | NOT RUN | Time owner |
| 13 (M13) | Payroll | NOT RUN | Payroll owner |
| 14 (M14) | Benefits | NOT RUN | Payroll owner |
| 15 (M15) | Performance | NOT RUN | Talent owner |
| 16 (M16) | Recruitment | NOT RUN | Talent owner |
| 17 (M17) | Training | NOT RUN | Talent owner |
| 18 (M18) | Engagement | NOT RUN | Engagement owner |
| 19 (M19) | IAM | NOT RUN | IAM owner |
| 20 (M20) | Workflow | NOT RUN | Workflow owner |
| 21 (M21) | Platform settings | NOT RUN | Platform owner |

## Executed safety checks in this partial slice

- PHPUnit command uses an in-memory SQLite test connection only; currently recorded targeted tests: 7 tests, 17 assertions, PASS (see `test-evidence/README.md`).
- `iam:migrate-v27 --help` shows dry-run, backup-confirmed, apply, and reason options; command implementation hard-fails apply and reports `mutation_enabled=false`.
- PHPStan, capability audit, architecture test, OpenAPI verification and DB-copy rehearsal must be recorded explicitly as `NOT RUN` until actual successful command output is attached.
- `iam:migrate-v27 --apply`: **DO NOT RUN in production**; it remains unavailable even on an isolated DB until a separate approved implementation/review.

## 2026-12-02 scoped code/synthetic evidence update

This is an additive status update. It does not change the release decision below.

| Check | Status | Evidence / note |
|---|---|---|
| Deployment fresh/legacy guard | **PASS (fake-Docker + real MySQL 8.4)** | Fake-Docker guard covers all preflight outcomes. Isolated MySQL run also returned `FRESH_EMPTY` before migrations and rejected the migrated 182-table schema with exit 2. No `--reset` path was exercised. |
| IAM UTC runtime date contract | **PASS (focused SQLite)** | Strict date-only inputs, half-open windows, role-expiry date semantics, UTC employment linkage, Notice business/IAM date separation and administrator/projection paths pass the focused matrix. |
| DATE shadow migration/preflight/backfill | **PASS (synthetic MySQL 8.4 only)** | Additive nullable shadow columns, read-only preflight and explicit-manifest atomic backfill pass in isolated MySQL 8.4. No real source rows, production backfill or runtime cutover was performed. |
| Role reference delete/writer locking | **PASS (synthetic MySQL 8.4 only)** | Real service-level writer processes contend with RoleAdminService::delete for CLI bindings, HTTP assignments, Workflow templates and Notice role audiences; raw lock-primitive tests cover both serial outcomes and zero-orphan assertions. |
| Frontend server-truth consumption | **PASS** | Focused Vitest 6 files / 47 tests; typecheck, lint and production build pass. Existing large-chunk warning remains. |
| OpenAPI/generated/action parity | **PASS** | IAM validity fields use `format: date`; instants remain `format: date-time`; generated API current; OpenAPI lint/validate and action parity pass. |
| Isolated MySQL 8.4 synthetic acceptance | **PASS** | Run `bf2dcadcd6219799dfb2f632`, MySQL `8.4.13`, UTC `+00:00`, `REPEATABLE-READ`, 20 tests / 193 assertions; cleanup PASS. Evidence under `evidence/v27-iam-mysql84/bf2dcadcd6219799dfb2f632/`, including source/image hashes and both real DB-gate logs. |
| Real source mapping/backfill/cutover | **BLOCKED / NOT RUN** | No approved source manifest, restore copy, owner mapping, reconciliation, freeze or backup/restore rehearsal in this run. |
| R08 / E01–E32 / 21 modules / full Playwright / gate:all | **NOT RUN** | Outside this plan's authorized scope. |
| Production apply | **NOT RUN / FORBIDDEN HERE** | `iam:migrate-v27 --apply` was not executed against any database. |

**Release decision remains NO-GO / BLOCKED** for production migration and cutover.
