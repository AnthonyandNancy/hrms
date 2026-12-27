# R26 safe-gate runner — static/tool results

Completed (UTC): 2026-12-26T04:24:58Z. HEAD: `190ee518`. Scope: SAFE gate-entry rows only. These are not functional product PASS results.

| # | Gate | Command (cwd) | Exit | Start UTC | End UTC | Raw output bytes (stdout / stderr) |
| ---: | --- | --- | ---: | --- | --- | --- |
| 2 | backend:pint | `.tools/php/php.exe vendor/bin/pint --test` (`backend`) | 0 | 2026-12-26T04:10:47.551Z | 2026-12-26T04:11:09.841Z | 2334 / 0 |
| 6 | contract:openapi-lint | `node deploy/scripts/openapi-lint.mjs` (repo root) | 0 | 2026-12-26T04:11:09.846Z | 2026-12-26T04:11:10.975Z | 52 / 0 |
| 8 | contract:actions-check | `node scripts/audit_action_manifest.mjs` (repo root) | 0 | 2026-12-26T04:11:10.978Z | 2026-12-26T04:11:12.993Z | 537 / 0 |
| 12 | frontend:lint | `pnpm lint` (repo root) | 0 | 2026-12-26T04:19:13.810Z | 2026-12-26T04:19:30.486Z | 188 / 0 (combined stream) |
| 15 | product:page-model | `node scripts/audit_page_model.mjs` (repo root) | 0 | 2026-12-26T04:11:42.492Z | 2026-12-26T04:11:42.908Z | 35 / 0 |
| 16 | product:ui-primitives | `node scripts/audit_ui_primitives.mjs` (repo root) | 0 | 2026-12-26T04:11:42.912Z | 2026-12-26T04:11:43.985Z | 61 / 0 |
| 17 | product:user-copy | `node scripts/audit_user_copy.mjs` (repo root) | 0 | 2026-12-26T04:11:43.991Z | 2026-12-26T04:11:44.177Z | 35 / 0 |
| 18 | product:page-components | `node scripts/audit_page_components.mjs` (repo root) | 0 | 2026-12-26T04:11:44.179Z | 2026-12-26T04:11:44.329Z | 257 / 0 |
| 20 | product:frontend-modules | `node scripts/audit_frontend_modules.mjs` (repo root) | 0 | 2026-12-26T04:11:44.332Z | 2026-12-26T04:11:44.664Z | 220 / 0 |
| 21 | product:single-company | `node scripts/audit_single_company.mjs` (repo root) | 0 | 2026-12-26T04:11:44.667Z | 2026-12-26T04:11:45.281Z | 35 / 0 |

#2: Pint PASS, 1,807 files. #6: `openapi-lint: OK (353 paths, 453 operations, 3.1.0)`. #8: `actions:check OK` (38 registered pages, 210 page actions, 49 service actions, 49 explicit write gaps, 0 owned capability gaps, 1 public write exception); #9 is the exact duplicate, not rerun. #15/#17/#21: JSON `ok:true`, empty `failures`. #16: `ok:true`, 219 Vue files scanned. #18: `ok:true`, 38/38 mappings, no missing or stale entries. #20: `ok:true`, 220 files scanned, 3 allowlist entries.

#12 used the exact gate name and no fix flag. `pnpm lint` led to `scripts/frontend-workspace.mjs lint` and `eslint . --max-warnings=0`; no lint diagnostics and `EXACT_RC:0`. The gate was invoked through a timed invoking-shell wrapper; no separate native child stdout/stderr record exists. The original single combined output was copied from the local tool record, keeping the wrapper-added `EXACT_RC:0` line and removing only the wrapper-added `shell exit 0` trailer; `12-frontend.stderr` is explicitly empty. See `12-frontend.meta.json` for exact provenance.

## Raw evidence and manifest

Numbered `.meta.json` records carry cwd, argv, command, UTC bounds, exit code, raw byte counts and applicable hashes. The numbered `.stdout` and `.stderr` files contain raw output. `summary.json` carries machine-readable results; `manifest.sha256` covers the runner-authored raw logs and diagnostics other than summaries and checks; `launcher-diagnostics/` retains rejected runner launch attempts and accidental capture mistakes (never counted as gate results).

## Changed-file check

Before and after the gates, read-only `git status --short --branch` was: `## main...origin/main`, modified tracked `docs/testing/后台管理系统全量测试与缺陷审计报告.md`, and untracked `docs/testing/evidence/R26_20261225_feeb236f/`. `git diff --stat` remained one docs test report with 158 added lines. Staged paths: none. The runner’s new evidence files are under the already-untracked evidence directory; git does not attribute the other files in it. See `changed-files-check.json`. No tracked business/source/package/config file changed in this comparison.

## Concerns and deviations

- Only SAFE rows were intentionally launched. No full gate:all, PHPUnit, PHPStan, Artisan, other classified gate, browser, API, DB, install, server, or explicit network command was used. Normal tool startup and PHP autoload were not file-open traced.
- The Windows evidence wrappers initially failed to locate `.cmd` shims. Python also collapsed colon-containing log paths. Those launch errors were not gate failures and their empty files remain in `launcher-diagnostics/`. Earlier wrappers that returned a nonzero/success status without their expected metadata were rerun with corrected logging; each final numbered raw log is one command run. The lint shim failures preceded the successful invoking-shell run.
- One shell wrapper inadvertently placed one temporary timestamp file in the repository root because of an unresolved shell variable. The exact path was checked and removed. A subsequent placeholder timestamp resolved to an adjacent task directory, not to the intended literal path; it was left untouched and the literal path did not exist. No other-agent report or business source was deliberately changed.
- Tool/session storage and Node compiler cache files may update outside the repository during execution. The evidence for lint is the combined stream in the shell tool record, not a separate stream-aware capture.
