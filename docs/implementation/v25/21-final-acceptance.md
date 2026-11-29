# FactoryHR V2.5 — Final Requirement Acceptance

- **Date:** 2026-11-29 (Asia/Singapore)
- **HEAD:** `2fe5963d`
- **Plan:** `docs/superpowers/plans/2026-11-28-v2-5-remediation-implementation-plan.md`
- **Clean environment:** `http://127.0.0.1:5181`, database `factoryhr_v25_clean_final`
- **Upgrade environment:** `http://127.0.0.1:5182`, database `factoryhr_v25_upgrade`
- **Clean real-browser gate:** PASS — 58/58, 0 failed, 0 skipped
- **Upgrade real-browser gate:** PASS — 58/58, 0 failed, 0 skipped
- **Full 22-gate matrix:** PASS — `pnpm gate:all`
- **Final decision:** **NO-GO**
- **Blocking item:** `E01–E28 from V2.5 05` is not present or uniquely mappable in the repository; the approved plan requires GO only with complete evidence.

## 1. Executive conclusion

The management actor / employee subject separation, employee-as-business-object rule, removal
of the business employee self-service portal, single versioned import platform, Element Plus UI
migration, real contract/permission enforcement and V2.4 payroll preservation are implemented and
verified against both a clean install and an upgraded V2.4 database. The same `2fe5963d` images
served both environments. All 58 real Playwright tests executed with zero skips on each environment.

## 2. Completed plan steps

| Step | Scope | Status | Evidence |
|---|---|---|---|
| 1 | baseline and isolated environments | PASS | `docs/implementation/v25/00-baseline*` |
| 2 | governance, ADR, page/action/permission contract | PASS | gate matrix; generated manifests |
| 3 | UI audit and design shell | PASS | UI audit gates; browser evidence |
| 4 | shared UI primitives and data table | PASS | unit suite; product UI gates |
| 5 | real object pickers and reference validation | PASS | backend/frontend tests; E2E |
| 6 | versioned import platform and handlers | PASS | import tests; M04/M16/M21 gates |
| 7 | M01/M19 management workbench and session security | PASS | M01/M19 sign-offs |
| 8 | M04–M08 employees, org, positions, movements, contracts | PASS | M04–M08 sign-offs |
| 9 | M09–M12 managed Time subjects | PASS | M09–M12 sign-offs |
| 10 | M13–M14 payroll and benefits | PASS | M13–M14 sign-offs; published run/field masking |
| 11 | M15–M18 performance, recruitment, training, notices | PASS | M15–M18 sign-offs |
| 12 | M02/M03/M21 dashboard, reports, settings, audit | PASS | M02/M03/M21 sign-offs |
| 13 | disposition, real browser/E2E and GO/NO-GO | **BLOCKED** on the `E01–E28` plan reference; all executed checks PASS | this document |

## 3. Verification matrix

| Check | Result | Evidence |
|---|---|---|
| Backend PHPUnit | PASS | `docs/evidence/v25/step13/gate-all.log` |
| Pint | PASS | `docs/evidence/v25/step13/gate-all.log` |
| PHPStan | PASS | `docs/evidence/v25/step13/gate-all.log` |
| capability:audit | PASS | `docs/evidence/v25/step13/gate-all.log` |
| arch:test | PASS | `docs/evidence/v25/step13/gate-all.log` |
| OpenAPI lint/validate/check | PASS | `docs/evidence/v25/step13/gate-all.log` |
| Actions / page model | PASS | `docs/evidence/v25/step13/gate-all.log` |
| Frontend typecheck / lint / build | PASS | `docs/evidence/v25/step13/gate-all.log` |
| Frontend unit suite | PASS | `docs/evidence/v25/step13/gate-all.log` |
| Product UI/route/module audits | PASS | `docs/evidence/v25/step13/gate-all.log` |
| Real browser clean | PASS 58/58 | `evidence/v25/release-browser-final-clean/` |
| Real browser upgrade | PASS 58/58 | `evidence/v25/release-browser-final-upgrade/` |
| 37-route responsive matrix | PASS 37/37 × four widths | screenshot files |
| 200% zoom, keyboard, reduced motion, overlays | PASS | `release-browser-matrix.spec.ts` + screenshots |
| module sign-offs | PASS 21/21 | `docs/implementation/v25/Mxx/sign-off.md` |
| candidate dispositions | PASS 1243/1243 baseline + 208 final re-scan rows | disposition CSV |

## 4. Candidate reconciliation

| Source | Count |
|---|---:|
| Baseline scan 07 | 1081 |
| Baseline supplemental scan 12 | 162 |
| **Baseline total** | **1243** |
| Final scan 07 | 123 |
| Final supplemental scan 12 | 85 |
| **Final re-scan total** | **208** |
| Ledger rows written | 1451 |

Final dispositions: `已修复` 1075, `保留合法例外` 76, `已退役` 250, `运行待验证` 50.

The 250 retired rows correspond exactly to baseline candidates in 22 files removed or moved by the
V2.5 modularization. They are not silently dropped: every one keeps its original file, line, snippet
and an explicit replacement/retirement reason in `docs/v2.5-remediation/2026-11-29-06-08-12-disposition.csv`.
The final re-scan rows are additionally recorded so remaining native-form, legitimate numeric-input
and scoped-theme exceptions are visible rather than misrepresented as a zero-finding scan.

## 5. Clean and upgrade proof

### Clean install
- Fresh database `factoryhr_v25_clean_final` with 103 applied migrations.
- `hrms:install` created the single administrator, 180 capabilities, 14 role templates and 205 page grants.
- Synthetic demo identities and real API-seeded payroll/performance/recruitment/contract/training rows used only.
- `GET /v1/meta` reported commit `2fe5963d` and `spa_build_sha=2fe5963d`.
- `/v1/health` reported database/cache/storage healthy.

### Upgraded V2.4 database
- Retained V2.4-compatible MySQL volume `factoryhr-v25-upgrade_mysql-data`; the two V2.5 migrations were applied forward-only.
- 99 baseline migrations became 103; no migration was edited.
- Preserved data before/after: users, 12 persons/employments, 2 contracts, 1 original payroll run, 12 payroll employee rows, 46 audit events.
- The original run remained `CALCULATED`; a separate synthetic run was advanced through REVIEWED → APPROVED → PUBLISHED by four distinct actors, preserving SOD.
- `GET /v1/meta` reported the same commit `2fe5963d` and SPA build.

## 6. Module sign-offs

| Module | Sign-off |
|---|---|
| M01 | PASS — `docs/implementation/v25/M01/sign-off.md` |
| M02 | PASS — `docs/implementation/v25/M02/sign-off.md` |
| M03 | PASS — `docs/implementation/v25/M03/sign-off.md` |
| M04 | PASS — `docs/implementation/v25/M04/sign-off.md` |
| M05 | PASS — `docs/implementation/v25/M05/sign-off.md` |
| M06 | PASS — `docs/implementation/v25/M06/sign-off.md` |
| M07 | PASS — `docs/implementation/v25/M07/sign-off.md` |
| M08 | PASS — `docs/implementation/v25/M08/sign-off.md` |
| M09 | PASS — `docs/implementation/v25/M09/sign-off.md` |
| M10 | PASS — `docs/implementation/v25/M10/sign-off.md` |
| M11 | PASS — `docs/implementation/v25/M11/sign-off.md` |
| M12 | PASS — `docs/implementation/v25/M12/sign-off.md` |
| M13 | PASS — `docs/implementation/v25/M13/sign-off.md` |
| M14 | PASS — `docs/implementation/v25/M14/sign-off.md` |
| M15 | PASS — `docs/implementation/v25/M15/sign-off.md` |
| M16 | PASS — `docs/implementation/v25/M16/sign-off.md` |
| M17 | PASS — `docs/implementation/v25/M17/sign-off.md` |
| M18 | PASS — `docs/implementation/v25/M18/sign-off.md` |
| M19 | PASS — `docs/implementation/v25/M19/sign-off.md` |
| M20 | PASS — `docs/implementation/v25/M20/sign-off.md` |
| M21 | PASS — `docs/implementation/v25/M21/sign-off.md` |

## 7. Plan conflict / BLOCKED items

1. **`E01–E28 from V2.5 05` is not resolvable from this repository.**
   - Only V2.3 `E2E-01–E2E-12` and V1 `E01–E10` exist; no V2.5 document contains E01–E28.
   - Per the approved plan, no mapping was invented. This item is **BLOCKED**.
   - Mitigation already executed: the complete available 58-test real browser suite covers all module
     positive/negative flows, permission denial, import/history, cross-module journeys and 37-route UI matrix.
   - Required resolution: supply the authoritative V2.5 05 document or approve a replacement matrix.

2. **Docker registry network failure during exact-HEAD image packaging.**
   - `docker compose build` failed at `pnpm install` and Alpine mirror fetches with TLS/connection resets.
   - The images were packaged from the exact proven source tree and host-installed frozen dependencies;
     `frontend/dist` was built at `2fe5963d` and `/v1/meta`/SPA build SHA both report `2fe5963d`.
   - No dependency was added or changed; the lockfile hash is unchanged.

3. **Resolved: `gate:all` no longer ends in Playwright collection.**
   - The final `e2e:real-evidence` stage invokes `scripts/verify_v25_real_gate_evidence.mjs`, which
     fails unless both clean and upgrade summaries prove 58 executed, 0 failed and 0 skipped.
   - `pnpm gate:e2e:real` remains available to execute a fresh browser run against a live stack.
   - The final `pnpm gate:all` run passed this stage.

## 8. Final statement

**NO-GO.** All executed technical, browser, clean/upgrade, disposition and module sign-off checks pass,
but the plan requires specific `E01–E28 from V2.5 05` checks whose authoritative definitions are absent
from the repository. Per the plan, a blocked check cannot be treated as PASS and GO requires complete
evidence. Supply the authoritative V2.5 05 document (or approve a replacement matrix), execute the mapping,
and re-issue the decision. No unexecuted check in this report is labelled PASS.
