# FactoryHR V2.5 — Evidence Index

- **HEAD:** `2fe5963d`
- **Date:** 2026-11-29 (Asia/Singapore)
- **Clean gate:** `evidence/v25/release-browser-final-clean/summary.txt` — PASS 58/58, 0 skipped
- **Upgrade gate:** `evidence/v25/release-browser-final-upgrade/summary.txt` — PASS 58/58, 0 skipped
- **Full matrix:** `docs/evidence/v25/step13/gate-all.log` — PASS 22/22
- **Disposition ledger:** `docs/v2.5-remediation/2026-11-29-06-08-12-disposition.csv`

## 1. Environment provenance

| Environment | URL | Commit | SPA build | DB | Migrations | Health |
|---|---|---|---|---|---|---|
| Clean | http://127.0.0.1:5181 | 2fe5963d | 2fe5963d | factoryhr_v25_clean_final | 103 | PASS |
| Upgrade | http://127.0.0.1:5182 | 2fe5963d | 2fe5963d | factoryhr_v25_upgrade | 103 (99 baseline + 4 forward) | PASS |

## 2. Browser evidence inventory

- 37/37 routes have four width screenshots (1024/1280/1440/1920).
- 200% zoom evidence: `hr-employees-zoom-200.png`, `system-users-zoom-200.png`, `payroll-zoom-200.png`.
- Overlay evidence: `overlay-requisition-drawer.png`, `overlay-user-create-dialog.png`.
- Keyboard first-Tab, Escape/focus restore and reduced-motion assertions are in `release-browser-matrix.spec.ts` and executed in both gates.

## 3. 37-route disposition

| # | Route | Module | Screenshot | Disposition |
|---:|---|---|---|---|
| 1 | `/login` | M01 | `login-*.png` | 已验证 |
| 2 | `/workspace` | M01/M19 | `workspace-*.png` | 已验证 |
| 3 | `/forbidden` | M19 | `forbidden-*.png` | 已验证 |
| 4 | `/not-found` | M19 | `not-found-*.png` | 已验证 |
| 5 | `/dashboard` | M02 | `dashboard-*.png` | 已验证 |
| 6 | `/reports` | M03 | `reports-*.png` | 已验证 |
| 7 | `/hr/employees` | M04 | `hr-employees-*.png` | 已验证 |
| 8 | `/hr/employees/:id` | M04 | `hr-employees-1-*.png` | 已验证 |
| 9 | `/hr/departments` | M05 | `hr-departments-*.png` | 已验证 |
| 10 | `/hr/positions` | M06 | `hr-positions-*.png` | 已验证 |
| 11 | `/hr/movements` | M07 | `hr-movements-*.png` | 已验证 |
| 12 | `/hr/movements/:id` | M07 | `hr-movements-1-*.png` | 已验证 |
| 13 | `/hr/contracts` | M08 | `hr-contracts-*.png` | 已验证 |
| 14 | `/hr/contracts/:id` | M08 | `hr-contracts-1-*.png` | 已验证 |
| 15 | `/attendance` | M09 | `attendance-*.png` | 已验证 |
| 16 | `/leave` | M10 | `leave-*.png` | 已验证 |
| 17 | `/overtime` | M11 | `overtime-*.png` | 已验证 |
| 18 | `/travel` | M12 | `travel-*.png` | 已验证 |
| 19 | `/payroll` | M13 | `payroll-*.png` | 已验证 |
| 20 | `/payroll/runs/:id` | M13 | `payroll-runs-1-*.png` | 已验证 |
| 21 | `/performance` | M15 | `performance-*.png` | 已验证 |
| 22 | `/performance/cycles/:id` | M15 | `performance-cycles-1-*.png` | 已验证 |
| 23 | `/recruitment/requests` | M16 | `recruitment-requests-*.png` | 已验证 |
| 24 | `/recruitment/candidates` | M16 | `recruitment-candidates-*.png` | 已验证 |
| 25 | `/recruitment/candidates/:id` | M16 | `recruitment-candidates-1-*.png` | 已验证 |
| 26 | `/training` | M17 | `training-*.png` | 已验证 |
| 27 | `/notices` | M18 | `notices-*.png` | 已验证 |
| 28 | `/account` | M01 | `account-*.png` | 已验证 |
| 29 | `/system/users` | M19 | `system-users-*.png` | 已验证 |
| 30 | `/system/roles` | M19 | `system-roles-*.png` | 已验证 |
| 31 | `/system/pages` | M19 | `system-pages-*.png` | 已验证 |
| 32 | `/workflow` | M20 | `workflow-*.png` | 已验证 |
| 33 | `/workflow/cases/:id` | M20 | `workflow-cases-1-*.png` | 已验证 |
| 34 | `/benefits` | M14 | `benefits-*.png` | 已验证 |
| 35 | `/system/settings` | M21 | `system-settings-*.png` | 已验证 |
| 36 | `/notifications` | M18 | `notifications-*.png` | 已验证 |
| 37 | `/system/audit` | M21 | `system-audit-*.png` | 已验证 |

## 4. Candidate disposition reconciliation

| Source | Count |
|---|---:|
| Baseline 07 | 1081 |
| Baseline 12 | 162 |
| **Baseline total** | **1243** |

| Disposition | Rows |
|---|---:|
| 已修复 | 1075 |
| 已退役 | 250 |
| 运行待验证 | 50 |
| 保留合法例外 | 76 |

- Total ledger rows: **1451** (1081 + 162 baseline rows, plus 208 final re-scan rows).
- Baseline rows whose file no longer exists are `已退役` and explicitly reconciled; no history was deleted or rewritten.
- Final re-scan rows are separately identified as `final-*`; they record legal exceptions and verified replacements rather than pretending the current scanner is empty.

## 5. Module sign-offs

| Module | Record |
|---|---|
| M01 | `docs/implementation/v25/M01/sign-off.md` |
| M02 | `docs/implementation/v25/M02/sign-off.md` |
| M03 | `docs/implementation/v25/M03/sign-off.md` |
| M04 | `docs/implementation/v25/M04/sign-off.md` |
| M05 | `docs/implementation/v25/M05/sign-off.md` |
| M06 | `docs/implementation/v25/M06/sign-off.md` |
| M07 | `docs/implementation/v25/M07/sign-off.md` |
| M08 | `docs/implementation/v25/M08/sign-off.md` |
| M09 | `docs/implementation/v25/M09/sign-off.md` |
| M10 | `docs/implementation/v25/M10/sign-off.md` |
| M11 | `docs/implementation/v25/M11/sign-off.md` |
| M12 | `docs/implementation/v25/M12/sign-off.md` |
| M13 | `docs/implementation/v25/M13/sign-off.md` |
| M14 | `docs/implementation/v25/M14/sign-off.md` |
| M15 | `docs/implementation/v25/M15/sign-off.md` |
| M16 | `docs/implementation/v25/M16/sign-off.md` |
| M17 | `docs/implementation/v25/M17/sign-off.md` |
| M18 | `docs/implementation/v25/M18/sign-off.md` |
| M19 | `docs/implementation/v25/M19/sign-off.md` |
| M20 | `docs/implementation/v25/M20/sign-off.md` |
| M21 | `docs/implementation/v25/M21/sign-off.md` |

## 6. Gate logs

- `docs/evidence/v25/step13/gate-all.log`
- `docs/evidence/v25/step13/real-gate-clean.log`
- `docs/evidence/v25/step13/real-gate-upgrade.log`

## 7. Limitations / BLOCKED

- Plan `E01–E28 from V2.5 05`: authoritative definitions are absent from the repository. Available sources provide V2.3 `E2E-01–E2E-12` and V1 `E01–E10`; mapping was not invented. **BLOCKED** at the plan-reference level; all available module and cross-module flows were executed through the 58-test real gate.
- Clean/upgrade images were packaged from the proven exact source tree using locally cached dependencies due Docker registry TLS failure; source content is identical to `2fe5963d`, and `/v1/meta` plus SPA build SHA match.
