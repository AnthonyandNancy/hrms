# V2.7 UTC IAM validity continuation progress

Plan: `docs/superpowers/plans/2026-12-01-v27-remaining-iam-remediation-plan.md`
Spec: `docs/superpowers/specs/2026-12-01-v27-utc-iam-calendar-day-design.md`
Baseline at continuation start: `46dccb38318a237b8d810830d7fc874b69496f40` on `v27-iam-remediation`.

## Decisions

- IAM current date uses server NTP-synchronized UTC, not company profile timezone.
- IAM date contract: strict `YYYY-MM-DD`; half-open `[valid_from, valid_to)`; start included, `valid_to` first inactive day; equal endpoints rejected; NULL open-ended.
- Target storage migration is SQL DATE shadow columns and one-way read/write evaluator cutover; historical TIMESTAMP values remain read-only audit sources only during bounded migration. No dual evaluator.
- Session/MFA/token/audit TTLs remain precise UTC instants.
- Unknown/nonmidnight/sentinel legacy rows without a reviewed day-set mapping block DATE NOT NULL/cutover/new PUT. No quarantine store is defined. No production data was queried/changed.
- Step9B MySQL RR, Step10 SoD/legacy route and MySQL lock gaps, Step15 historic audience and MySQL RR freshness remain blockers.

## Completed

- Task 1: requirements decomposition, ADR-0043, UTC design spec, requirements breakdown, raw IAM consumer inventory and corrected existing plan reference completed. `git diff --check` passed at recorded checks.
- Task 2: complete (`6d39a2e8 feat(iam): add UTC binding date range value`; independent review approved — Spec and Code Quality approved, no findings). RED 23 expected class-not-found errors/0 assertions; GREEN 22 tests/56 assertions PASS; scoped Pint PASS. Repository PHPStan 1GB completed with 5 unrelated Talent/Time findings (overall PHPStan FAIL, no Task2 files reported).
- Task 3: complete pure legacy UTC-day mapper (`3b082113 feat(iam): add legacy binding date mapper`; fix `c75333a0 fix(iam): honor proven null binding projection`). Final RED follow-up 2 failures/14 tests; GREEN 14 tests/434 assertions PASS; adjacent Task2+BindingValidity 28 tests/65 assertions PASS; Pint PASS; focused PHPStan on new production types clean. Independent Task3 review and NULL-sentinel re-review both APPROVED (Spec/Code Quality, no findings). No database/consumer/migration changes; true source preflight/cutover remains BLOCKED.
- Task 8A local notice lifecycle correction: `749197c3` commits NoticeService retract guard + test; `ff7c9072` commits only filtered submit/decide/remind GovernanceService hunks. Independent reviews approved both (no functional findings). Focused notices 53 tests/447 assertions PASS; Pint PASS. Historical date/mapping/notice subset before Step8B was 95/946; final current expanded matrix is 112/1,004. SQLite proves state guards/transaction enclosure only, not locks/RR. PHPStan overall FAIL with 5 unrelated Talent/Time findings. MySQL concurrency and historic snapshot recovery remain BLOCKED. Existing NotificationService send-before-outer-transaction-commit is a separate after-commit/outbox concern.

## Bootstrap changes / non-task scope

- Backend Boost rules required installing `laravel/boost` and `boost:install`; `backend/composer.json`/`composer.lock`, `backend/AGENTS.md`/`CLAUDE.md`, `.claude`, `.grok`, `.mcp.json`, `boost.json` changed/created as bootstrap output. Composer reported five security advisories and one pre-existing PSR-4 warning. Reconcile these changes separately before integration.
- Root integration worktree still contains pre-existing dirty Step15 audience/snapshot work. Do not stage whole files blindly. In particular, GovernanceService `publish/archive/restore/snapshotRecipients` changes remain uncommitted and outside the Task8A commits.

- Latest exact code HEAD is `5bff2322`. The Step9B/10 source refresh below is a read-only snapshot at HEAD `ff7c9072`; the additional restore guard commit does not change those IAM route findings.

- DATE schema/source cutover is BLOCKED: no approved restored MySQL source copy, row-level UTC day-set/unique reconciliation, lineage for legacy sentinel, or Product/Security approval. No production data query/write/apply.
- IAM runtime consumers have not switched to DATE shadow columns; new binding API routes stay unregistered.
- Step9B/10 MySQL RR/writer locking, SoD/legacy-route/OpenAPI contract integration, Step15 MySQL transitions/RR freshness and unknown historical recipient recovery remain BLOCKED or NOT RUN.
- Latest read-only source refresh at integration HEAD `ff7c9072`: Step10 role-bindings GET/PUT routes are not registered; direct `/bindings/{id}` DELETE still returns 200 rather than planned 410; legacy `/users/{id}/roles` writes remain; binding service still uses CompanyBusinessDate/timestamps unlike ADR-0043 UTC/DATE contract. Step9B role detail GET absent, RR assignment race and cross-owner reference/delete race remain BLOCKED.
- Step8A notice writer commits `749197c3`,`ff7c9072` have approved local guards; SQLite evidence is not MySQL concurrency proof. Historical focused subset before Step8B reported 95 tests/946 assertions; final current expanded matrix is 112/1,004 in implementation-result.md. Dirty Step15 recipient patch remains uncommitted.
- Restore provenance guard complete in `5bff2322` (`fix(engagement): reject unknown notice restore provenance`), only the restore method + `NoticeRestoreProvenanceTest`. Exact-case and full restore-method reviewers APPROVED (Spec/Quality, no findings); tests cover NULL, arbitrary unknown, lowercase status and known DRAFT prior state. Fresh provenance test 4/31 PASS; Governance+V27RoleAudience 28/227 PASS; final expanded matrix 112/1,004 PASS; Pint/diff-check PASS. SQLite only, no MySQL lock proof. Other dirty publish/archive/snapshotRecipients hunks remain excluded.
- A partial `EloquentUserAudienceDirectory` Clock-UTC override experiment and dedicated test were withdrawn before commit after independent review found a Critical cross-layer mismatch: ROLE audience membership would use UTC while Notice `resolvedOn`/caller preview and People employment/contract eligibility continued using caller/company date; role expiry also remains an instant. The added test was removed and existing Step15 V27RoleAudience/Workflow fixtures restored to their prior values. The complete UTC-as-of contract for notice preview/publication, People account-link qualification, IAM bindings and role expiry remains BLOCKED pending a coherent caller/response/storage design. No production files from this experiment remain modified beyond the pre-existing dirty Step15 patch.
- Overall remains PARTIAL/BLOCKED; no main merge/push, no `gate:all`, E01-E32, 21-module matrix or production migration apply.

## 2026-12-03 approved follow-up plan (current work)

- Plan: `docs/superpowers/plans/2026-12-02-v27-iam-remediation-follow-up-implementation-plan.md`; post-run HEAD observation `c6dd60e1ebdc49afc40e589c1b01c3163e75b852`. No commit/push/merge; preserve `nul` and all earlier changes. Earlier paragraphs are historical snapshots, not current follow-up status.
- Steps 1–2 complete: UTC secondary authorization and runtime-day/shadow/session fail-closed fixes; RED/GREEN recorded in plan. Runtime has not switched to DATE shadows.
- Step 3 complete within gate scope: final fake-Docker suite PASS; isolated fresh/existing gate and real integration-runner Laravel write-PDO identity PASS. PA-3 refuses reset before Docker. No ordinary/demo full-stack install or production-image parity claim.
- Step 4 / R07 BLOCKED: app-account lock metadata visibility unproven, actual service-writer role-lock wait not observed. No permission expansion, PROCESS, INNODB_TRX or substitute wait evidence.
- Step 5 / R08 complete: independent exact-24 manifest and strict JUnit/result/transport gate; verifier self-test 13 transport cases PASS. Step 6 / R09–R10 isolated synthetic negatives PASS with unchanged source/shadows.
- Step 7 DTO/OpenAPI/generated-type/backend/UI work implemented: contract/API 13/145 and UI 25 tests PASS; actual roles[].valid_to=null covered. Live grants[].valid_to=null remains BLOCKED by authority_bindings.valid_to NOT NULL; no fabricated row or storage change.
- Final-source run `9d371f2bb89ba6d9bc492eca`: MySQL8.4.13 UTC/RR; exact24 tests/285 assertions, zero failures/errors/skips/incomplete; harness16/0/0; cleanup PASS. Run6a4 is pre-PHPStan-correction historical evidence, not current-source proof.
- Seven diagnostics in two changed/new PHP files corrected without suppression/assertion weakening. Full PHPStan still FAIL with 26 diagnostics outside those files; no baseline attribution. Fresh final verification recorded in 9d/static-analysis-results.txt.
- Step 8 documentation/file/evidence reconciliation complete within available evidence; R12 provenance PARTIAL because runner did not capture execution-time Git HEAD/dirty state. Source digests do not prove Git state; post-run observations are not retroactive proof. Ignored local handoff reports are not tracked deliverables.
- Production NO-GO. Persistent/reference DB, production source mapping/backfill/cutover, ordinary deploy/demo/reset, full gate:all, E01–E32, 21-module matrix and full Playwright NOT RUN.
