# V2.5 Step 6 — versioned import platform

Status: backend + frontend implementation complete; production gate matrix is recorded in
`gate-all.log`. The page-scoped UI primitive baseline is still non-zero and remains owned by
later module migration steps.

## Implemented

- Platform-owned `import_jobs` / `import_rows` with versioned state machine
  `UPLOADED → VALIDATING → INVALID|READY → RUNNING → SUCCEEDED|PARTIAL|FAILED`.
- Backend-owned Chinese template metadata and deterministic XLSX workbooks
  (`填写数据`, `填写说明`, `可选字典`, `模板信息`) plus UTF-8 CSV fallback.
- Secure parser limits (10 MB file, 10,000 data rows, 100 columns, bounded XLSX expansion),
  duplicate/blank/unknown header rejection and formula/macro/external-link rejection.
- Nine domain handlers registered lazily through the Platform registrar:
  employees, departments, positions, contracts, punches, leave openings, compensation,
  benefit enrollments and candidates. Each calls its owning module service; Platform never
  writes business tables.
- Zero-business-write preview with actor/file/schema/scope/expiry binding; commit requires the
  preview hash and Idempotency-Key, then reauthorizes and revalidates per row.
- Partial-success row outcomes, retryable failed rows, authorized CSV with safely escaped error download,
  and import job history scoped to the caller's authorized import domains.
- Shared `ImportWizard.vue` with template choice/download, upload, preview counts/rows,
  explicit confirm, result, error download, retry, stale-preview recovery and dirty-close guard.
- Employee list import entry and real `import_jobs` history drawer; SystemAuditPage import-history
  panel. The legacy `employee_import_batches` read path is no longer used by these UIs.
- OpenAPI, routes, endpoint matrix, page/action manifest and generated clients updated together.
- `DataTable.rowTestId` restored after the Element Plus conversion; table row selectors now
  target rendered body rows rather than Element Plus hidden column templates.
- `FormDialog`/`FormDrawer` forward HTML attributes so page-level `data-testid` hooks land on the
  real overlay root.

## Verification

| Check | Result |
|---|---|
| Full backend suite | PASS — 1,728 tests / 61,854 assertions |
| Import feature suites | PASS — 75 tests (platform security, pilot, all nine handlers) |
| Contract suites | PASS — 70 tests / 14,106 assertions |
| Full frontend unit suite | PASS — 121 files / 731 tests |
| Focused import/wizard/audit UI | PASS — 37 tests |
| Typecheck / lint / production build | PASS |
| Pint / PHPStan / architecture / capability audit | PASS |
| OpenAPI lint / validate / check | PASS |
| Action manifest / actions check / page model | PASS |
| Playwright collection | PASS — 53 tests / 17 files |
| Live isolated upload → preview → commit | PASS — see `live-import-run.txt` |

## Gate matrix

`pnpm gate:all` result: **FAIL at `product:ui-primitives`** after all preceding gates passed
(backend PHPUnit/Pint/PHPStan/capability/architecture, OpenAPI lint/validate/check, action
manifest/actions check, frontend typecheck/lint/unit/build, page model). The remaining product
gates were then executed directly and passed:
`product:user-copy`, `product:page-components`, `product:route-coverage`,
`product:frontend-modules`, `product:single-company`, `e2e:collect`.

UI audit: 1718 pre-existing page-scoped failures across 220 SFCs; **0** failures touch
`ImportWizard.vue`, `EmployeeImportDrawer.vue`, `importHistory.ts`, `SystemAuditPage.vue` or
`EmployeeListPage.vue`. This is a recorded `FAIL` for the repo-wide baseline, not a Step 6 PASS.

## BLOCKED / NOT CLAIMED

- Full real-browser import journey (10-row upload, repeat-import dedupe, one-row correction,
  visual wizard at four widths) is deferred to the Step 13 browser/visual gate. Only spec
  collection and a real API/DB live run were executed here.
- Page-scoped UI primitive audit remains non-zero (pre-existing baseline owned by Steps 7–12).
  The new import surfaces (`ImportWizard`, import history drawer, audit history panel) report
  no violations.
- `import_jobs` migration targets the clean/upgraded Docker stacks only after the Step 1 images
  are rebuilt from the Step 6 commit; that rebuild belongs to the final evidence pass.
