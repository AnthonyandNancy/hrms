# V2.7 IAM migration release checklist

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
| E02 | Repeat installation does not duplicate admins/reset passwords/overwrite ordinary roles; catalog sync repeat remains idempotent and does not reset ordinary roles (source requested by review: `03_逐模块施工计划_全系统闭环验收.md`; source file is absent from this checkout, requirement wording supplied by reviewer) | NOT RUN |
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
| E31 | Four IAM entry points measured in a real browser at 1440, 1920, 1280, and 1024 widths; capture layout evidence and verify no single-character wraps, fixed action column, internal table horizontal scrolling, fixed overlay header/footer, 36px controls, and 24px page padding (source requested by review: `03_逐模块施工计划_全系统闭环验收.md`; source file is absent from this checkout, values cross-checked against V2.7 implementation plan) | NOT RUN |
| E32 | Negative tests prove authorization cannot be bypassed through legacy API, CLI, Web, or fabricated page/resource paths; each legacy entry rejects unauthorized actor/forged resource use (source requested by review: `03_逐模块施工计划_全系统闭环验收.md`; source file is absent from this checkout, requirement wording supplied by reviewer) | NOT RUN |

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
