# FactoryHR V2.5 — Final Requirement Acceptance

- **Date:** 2026-11-30 (Asia/Singapore)
- **Branch:** `v25-e04-e06`
- **Authority:** V2.5 `05_AI分模块执行计划与生产验收.md`, SHA-256 `b4056977f8486d18ceb2ab8af5a29a6e22fe79c4be39fc0d46f527d9b2b64380`
- **Clean real browser:** PASS 60/60, 0 failed, 0 skipped
- **Upgrade real browser:** PASS 60/60, 0 failed, 0 skipped
- **Full gate matrix:** PASS 22/22
- **E01–E28:** PASS 28/28 (`e01-e28-acceptance.md`)
- **Final decision:** **GO**

## 1. Conclusion

Every V2.5 authority requirement is implemented and verified on both a clean install and an
upgraded V2.4 database at the same commit. All 60 real Playwright tests executed with zero skips
on each environment; `pnpm gate:all` passed all 22 gates.

## 2. E04 and E06 closure

| Item | Requirement | Implementation | Evidence |
|---|---|---|---|
| E04 | reject unknown/inactive grade | `PositionCatalogService::assertActiveGrade()` shared by HTTP create/update and import preview/commit | `PositionGradeValidationTest` (4), `OrganizationImportHandlersTest`, `import-update.spec.ts` |
| E06 | create/update import, blank = unchanged, explicit clear, replay-safe | `import_jobs.mode`, shared `ImportUpdateIntent`/`ResolvesImportUpdates`, `__CLEAR__`, mode-bound preview hash, duplicate-key rejection, clear confirmation | nine `*UpdateImportTest` suites, `ImportUpdateSafetyTest`, `import-update.spec.ts` |

Update mode is implemented for all nine domains: employee, department, position, contract, punch,
leave opening, compensation, benefit, candidate. Immutable business keys and non-updatable fields
are rejected server-side; every write goes through the owning module service.

## 3. Preserved V2.4 behaviour

- Payroll rules, rule versions and immutable snapshots unchanged.
- Published payslips and payroll runs remain read-only.
- Original upgrade run 1 and its 12 employee rows preserved.
- Punch records remain immutable evidence; punch update creates a correction Case.
- Leave ledger remains append-only (ADJUST / REVERSE + replacement GRANT).
- No IAM account is created by any employee import.

## 4. Verification matrix

| Check | Result |
|---|---|
| Backend PHPUnit | PASS — 1922 tests / 62,675 assertions |
| Frontend Vitest | PASS — 123 files / 756 tests |
| Pint / PHPStan / architecture / capability audit | PASS |
| OpenAPI lint / validate / check, actions check | PASS |
| Frontend typecheck / lint / production build | PASS |
| Product page-model / UI primitives / copy / route / modules / single-company | PASS |
| Clean real browser | PASS 60/60 |
| Upgrade real browser | PASS 60/60 |
| 37-route × four widths, 200% zoom, keyboard, reduced motion, overlays | PASS |
| E01–E28 | PASS 28/28 |

## 5. Sidebar navigation defect

Reported by the user and fixed in this branch: the sidebar ordered groups by the smallest page
`menu.order`, so the system group (order 101) appeared before recruitment/candidates/training/engagement.
`buildNavigation()` now uses an explicit controlled `GROUP_ORDER` and maps `benefits`, `notifications`
and `workflow` to their business groups. Regression tests assert every business group precedes the
system group and that the three shared pages group correctly.

## 6. Residual risks

- Money and payroll arithmetic remain integer minor units with decimal-string rates; no float.
- Concurrent MySQL lock behaviour under multi-process load was not separately load-tested; row locks
  and unique constraints are in place and unit/integration tests cover the sequential paths.
- Docker registry TLS resets required local image packaging from the exact source tree; `/v1/meta` and
  the SPA build SHA both report the tested commit.

## 7. Final statement

**GO.** All E01–E28 acceptance items pass with executed evidence. No unexecuted or failed check is
reported as PASS.
