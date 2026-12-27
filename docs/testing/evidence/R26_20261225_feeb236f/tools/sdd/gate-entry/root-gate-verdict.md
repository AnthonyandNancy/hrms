# R26 gate-entry Root verdict

Static triage and safe execution are separate. The 22-entry matrix was statically reviewed first; only entries classified SAFE were executed. No `pnpm gate:all`, PHPUnit, Artisan, install, browser, server, API, DB or explicit network operation was run in this gate stage.

## Evidence

- Static review: `gate-entry-static-review.md` (45235B, SHA256 `fc94418d368df0c66546582f4a921cf0c9c63fd8f6c70511f9e205a9f2ffed00`), `EXECUTED: none`, counts 11 SAFE / 10 CONDITIONAL / 1 UNSAFE.
- Safe-run summary: `safe-run/summary.md` (5361B, SHA256 `5aad13ba177a6bb65867673228191e46b4f86c8c3a2d732158695c0f12bf5ae7`), raw logs and per-entry metadata under `safe-run/`.
- Read-only changed-file check: `safe-run/changed-files-check.json` (713B, SHA256 `3a66d8a654c2e7828058c754b126f5d005f36a5eb53253c075a425fffa7b0aef`); before/after status identical, no staged paths and no tracked business/source/config/package change from the runner.

## SAFE rows executed

| # | Gate | Exit | Root disposition |
| ---: | --- | ---: | --- |
| 2 | backend:pint | 0 | PASS static/tool gate (1,807 files) |
| 6 | contract:openapi-lint | 0 | PASS static/tool gate (353 paths / 453 operations) |
| 8 | contract:actions-check | 0 | PASS static/tool gate (38 pages / 210 page actions / 49 service actions / 49 explicit write gaps / 0 owned capability gaps / 1 public write exception) |
| 9 | contract:action-manifest | not rerun | Exact duplicate of #8; same command and evidence, not a second execution |
| 12 | frontend:lint | 0 | Exit-0 observed with capture limitation: timed invoking-shell wrapper/combined output, no separate native child streams; not used as sole evidence for any functional claim |
| 15 | product:page-model | 0 | PASS static/tool gate |
| 16 | product:ui-primitives | 0 | PASS static/tool gate (219 Vue files) |
| 17 | product:user-copy | 0 | PASS static/tool gate |
| 18 | product:page-components | 0 | PASS static/tool gate (38/38 mappings) |
| 20 | product:frontend-modules | 0 | PASS static/tool gate (220 files) |
| 21 | product:single-company | 0 | PASS static/tool gate |

These results certify only the named static/tool checks at HEAD `190ee518`. They are not functional product PASS, API/browser evidence or a statement that unresolved source/document/atomic gaps are closed.

## Not executed / blocked

- **UNSAFE #1 backend:phpunit — BLOCKED.** `backend/phpunit.xml` has no forced env isolation; inherited `DB_*`/`DB_URL` can redirect `RefreshDatabase` to a real DB. Even under SQLite it writes result cache, logs, private reporting files and test outputs, and includes exec/install/demo/IAM-mutation tests. Running it as-is is forbidden. The safe fix would require product test/config changes outside this audit's no-business-edit boundary; no PHPUnit result is claimed.
- **CONDITIONAL #3 phpstan, #4 capability, #5 arch, #7 openapi-validate, #10 openapi-check, #11 typecheck, #13 frontend-unit, #14 frontend-build, #19 route-coverage, #22 e2e:real-evidence — NOT RUN.** Reasons remain those in the static review: OS-temp/cache or build/dist writes, real-env boot, telemetry/network, child spawn, or stale static evidence not bound to HEAD. #22 is not Playwright collection.
- No full gate closure is claimed. A passing safe subset cannot offset the blocked PHPUnit gate or the conditionals.

## Runner deviations retained

- Windows launcher/`.cmd` and colon-path issues caused rejected runner attempts; they are under `safe-run/launcher-diagnostics/` and are not gate results.
- One shell-variable typo created a temporary timestamp file in the repository root; it was verified and removed. A second timestamp resolved to an adjacent task directory and was left untouched; the intended literal path did not exist.
- Node/PHP package caches may update outside the repository; the runner did not trace every ordinary tool startup. #12's combined stream provenance is explicitly recorded in `12-frontend.meta.json`.
