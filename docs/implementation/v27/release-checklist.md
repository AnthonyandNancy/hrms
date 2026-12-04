# V2.7 IAM migration release checklist

**当前状态（2026-12-04，Asia/Singapore）** 10:50 的 IAM 专项已通过隔离验收。生产放行维持 **NO-GO / BLOCKED**。生产 R01–R09 仍按各自门禁记录。[当前实施结果](implementation-result.md#2026-12-04--1050-iam-专项实施结果)

- 专项 R07 是角色真实写入口锁等待，R11 是开放结束授权边界和预览。两者在 `42039b87`、运行 `485d879a73be9604a60c0ebc` 通过。35 项、557 个断言，MySQL 8.4.13、UTC/RR、实际写 PDO、8 次角色主键锁等待、4 次目录锁等待及清理均已核验。[MySQL 实跑](../../../evidence/v27-iam-mysql84/485d879a73be9604a60c0ebc/acceptance-evidence.txt)
- 四种尺寸、五个场景的真实 Chromium 在同一实现提交通过。[浏览器证据](../../../evidence/v27-iam-browser/497d094292be5b54/browser-result.txt)
- 生产 R07 为权限目录发布与会话安全版本，生产 R08 为业务对账。真实旧库恢复、批准映射、生产回填和切换仍待执行。完整 E31、E01–E32、全量 Playwright、21 模块矩阵及 `gate:all` 均为 **NOT RUN**。

## Historical 2026-12-02 scoped V2.7 remediation delivery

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

## 2026-12-04 current follow-up update

以下为前一轮执行记录。当前专项的源码、最终运行及放行状态见页首。

**Production release: NO-GO / BLOCKED. Follow-up acceptance: PARTIAL / BLOCKED.** The approved [follow-up plan](../../superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md) was executed in the existing dirty `v27-iam-remediation` worktree, baseline HEAD `c6dd60e1ebdc49afc40e589c1b01c3163e75b852`. No commit, push or merge was performed. Historical records above are retained, not current-source release approval. Earlier concurrency PASS rows do not establish follow-up R07's actual service-writer lock waits.

**Keep ID namespaces separate:** follow-up **R07** = actual service-writer role-lock waits; follow-up **R08** = runner execution integrity. This checklist's production **R07** = publication/security epoch; production **R08** = business reconciliation. Passing the follow-up R08 does not close production R07/R08, any E01–E32 item, or the 21-module matrix.

| Follow-up item | Current disposition | Scope boundary |
|---|---|---|
| Steps 1–3 / R01–R06 | **PASS (scoped)** | UTC preview reauthorization, runtime-equivalent DATE mapping, owned UTC/RR transaction guards and first-install gate. Fake-Docker verifies launch ordering/error closure; isolated MySQL verifies SQL gates and Laravel effective write-PDO identity. This is not an ordinary/demo full-stack deployment or staging/production equivalence. `--reset` is rejected before Docker under PA-3. |
| Step 4 / follow-up R07 | **PASS (2026-12-04)** | Run `b3e31a1af443c347d7770161` observes the exact two-connection `roles` PRIMARY RECORD X-lock wait in both orders through `data_lock_waits`, with `THREAD_ID`->`PROCESSLIST_ID` mapping and quoted `LOCK_DATA` matching. The run-scoped app account holds SELECT on only three Performance Schema tables (no PROCESS, no SUPER), proven at runtime by `observer-preflight.txt`. Eight real-entrypoint identities (HTTP/Workflow/Notice in both orders, plus CLI-vs-CLI) and zero-orphan assertions. CLI-vs-delete is impossible because catalog roles are `KIND=PROTECTED`. Historical denial: [a1ac812f](../../../evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt); current: [b3e31a1a](../../../evidence/v27-iam-mysql84/b3e31a1af443c347d7770161/acceptance-evidence.txt). |
| Step 5 / follow-up R08 | **PASS** | Exact independent JUnit manifest: 24/24 identities, no failures/errors/skips/incomplete. This does not convert the R07 concurrency tests into actual-wait proof. |
| Step 6 / R09–R10 | **PASS (synthetic isolated MySQL)** | 2038 sentinel and active-day mismatch are distinct negative cases; each blocks backfill and verifies source and three-table shadow values unchanged. No real source mapping is approved. |
| Step 7 / R11 | **PASS (2026-12-04)** | `authority_bindings.valid_to` is nullable via a forward-only anonymous-class migration; planner, materializer signatures, `BindingGrant`, repository, coverage and admin guard all preserve a real NULL, and the 2038 sentinel no longer means open-ended. A live HTTP open-ended role binding yields `grants[].valid_to=null` in the permission preview (negative-proven before the fix). Preview DTO/OpenAPI/generated client/UI still align; storage, payload, POST contract and `/v1/me/permissions.actions` are unchanged; an open-ended delegation may only be granted by an open-ended holder. |
| Step 8 / R12 | **Evidence/docs updated; not all-pass** | See [current implementation result](implementation-result.md#2026-12-04-current-follow-up-update) and [inventory update](utc-iam-consumer-inventory.md#2026-12-04-current-follow-up-update). |

### Final-source evidence and scoped checks

Latest final-source isolated run **`7edd9dabf9f9ca645f640bbd`**: MySQL **8.4.13**, `+00:00`, `REPEATABLE-READ`; fresh gate PASS, migrated 182-table schema rejected, real Laravel write-PDO target matched, app user denied access to `factoryhr`; exact **24 identities / 24 tests / 285 assertions / zero failures, errors, skips and incomplete**; harness **16/0/0**, cleanup **PASS**. Run-start provenance reports `DIRTY_NOT_A_CLEAN_COMMIT` at `c6dd60e1…` with 0 staged / 39 unstaged tracked / 233 untracked nonignored; it is not a clean-commit claim. Harness zero-blocked is not the absence of follow-up R07. Evidence: [summary](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/summary.txt), [hashes](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/source-hashes.txt), [JUnit identities/results](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/test-results.txt), [run-start provenance](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/git-provenance.txt), [sanitized acceptance](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/acceptance-evidence.txt). The separate [R07 observer denial](../../../evidence/v27-iam-mysql84/a1ac812fdffca248f916cc95/acceptance-evidence.txt) is not a suite PASS. Run `9d371f2bb89ba6d9bc492eca` and its [static report](../../../evidence/v27-iam-mysql84/9d371f2bb89ba6d9bc492eca/static-analysis-results.txt) remain an earlier post-correction checkpoint. Canonical OpenAPI SHA-256: `ff012db7485abfcdbd0f49ce53728be795304235f44c317c0d4392e72c0bf30c`.

Run **`6a4cfee0c95b4585479d4cbf` is PRE-CORRECTION / HISTORICAL**, not final-source evidence: its verifier digest differs from final/current (`25747f62147e04679724aeeb387902ddcfbcbb40ddd8d6b7dc0fc76afe0ed78c` vs `cb0517bc9d7dd98fb8d3da421a79e2bcdbb79c4307050a6eed62a4393c2ab026`). Its 33-diagnostic PHPStan record remains historical; no evidence file was overwritten or rehashed.

- Post-correction `V27IamMigrationTest`: **26 tests / 128 assertions PASS**; verifier self-test: exact 24 identity/XML checks and **13 strict transport cases PASS**.
- Fresh root combined affected backend regression: **exit 0, 216 tests / 2,584 assertions PASS**. Fresh Pint `--test --cache-file=NUL` on all **13 selected current changed/new PHP paths**: **exit 0, PASS 13 files** (not repo-wide).
- Fresh full PHPStan after final edits: **FAIL, exit 1, 5 diagnostics** in two unrelated Talent/Time files; none on a changed path. No independent baseline comparison was run, so they are not labeled pre-existing and this is not a PASS. The earlier 26-diagnostic result is historical. Latest runtime evidence is the [7edd summary](../../../evidence/v27-iam-mysql84/7edd9dabf9f9ca645f640bbd/summary.txt); run 9d remains an earlier checkpoint.
- Earlier scoped frontend/contract/OpenAPI/action/capability/architecture and preview Vitest checks remain recorded in `implementation-result.md`; do not infer they were rerun in the fresh post-correction backend regression.
- **Git provenance caveat:** runner hashes establish file digests only, not execution-time Git HEAD or dirty/staged state. Worktree was dirty; recorded HEAD is not automated run provenance.

### Production release gates still open

- [x] Follow-up R07 actual writer-wait evidence under the run-scoped isolation/account boundary (**PASS** in `b3e31a1a…`; SELECT-only observer on three Performance Schema tables).
- [x] Live grant `valid_to=null` API case (**PASS**; nullable storage landed by forward-only migration with null-preserving planner/materializer/preview).
- [ ] Owner-approved source manifest/mapping and representative backup/restore rehearsal.
- [ ] Production release R01–R09, including publication/security epoch and business reconciliation.
- [ ] Real-source DATE backfill, NOT NULL tightening, runtime DATE switch/cutover.
- [ ] E01–E32, 21-module matrix, full Playwright/visual acceptance and `gate:all` (**NOT RUN**, outside this follow-up).

No persistent/reference DB, real deploy/demo/reset, business reconciliation, production backfill/cutover or `iam:migrate-v27 --apply` was performed. **Do not deploy, reset, backfill, cut over or infer production GO from this synthetic run.**
