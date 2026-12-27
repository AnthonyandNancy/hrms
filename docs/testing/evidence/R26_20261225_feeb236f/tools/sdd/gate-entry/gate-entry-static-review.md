# R26 Gate-Entry Static Safety Review

- Audit date: 2026-12-26 (Asia/Singapore)
- Repository: `D:\code\ai\factoryHR`
- Audited worktree HEAD (read-only `git rev-parse --short HEAD`): `190ee518`
- Scope: root `package.json` authoritative `gate:all` 22-step matrix and every referenced script/config; `backend/phpunit.xml` plus bootstrap/base test case/related config; `frontend/scripts/generate-api.mjs`; selected feature/integration tests and scripts that may mutate state or spawn processes.
- Method: **static file inspection only**. No `pnpm gate:all`, PHPUnit, Artisan, install, app/server, browser, API, DB, network, or any test/gate was executed. Actual `.env` and secrets were not read.
- Status semantics: this is a pre-execution safety triage, not a product verdict. Static risks below are not executed failures.

```text
EXECUTED: none
PASS: 0
FAIL: 0
```

## Classification rubric and counts

| Class | Count | Rubric |
| --- | ---: | --- |
| SAFE | 11 | Statically read-only: reads files/config and emits stdout/exit code only; no persistent writes, subprocess spawn, network, or DB. |
| CONDITIONAL | 10 | Bounded or contained side effects (OS-temp files, ignored build/cache artifacts, local read-only subprocess spawn, Redocly network telemetry/update check), or material precondition/coverage caveat. Must be accepted or conditioned before execution. |
| UNSAFE | 1 | Can mutate or destroy persistent DB/repo state as written and without precondition; blocked pending fixes. |
| **Total** | **22** | Matches the 22 entries in `package.json` `gate:all`. |

## Authoritative launcher (`pnpm gate:all`)

- `package.json:29` defines `gate:all` as an inline `node -e` script. It builds a 22-element `gates` array and runs each via `spawnSync(cmd, args, {cwd: join(root, cwd), stdio: 'inherit', shell: win && cmd === 'pnpm', env: {...process.env, ...extra}})`.
- Fail-fast: the first `r.error || r.status !== 0` exits with that status; there is no `|| true` or ignore flag.
- Only `frontend:build` receives an `extra` env (`VITE_API_MODE: 'http'`). Every other gate inherits the full parent environment unchanged.
- PHP is hard-coded to `.tools/php/php.exe` regardless of platform (`package.json:29`); the file exists in this worktree (183,808 bytes, mtime 2026-11-18). This is a portability concern, not a safety mutation.
- The 22-entry array contains a duplicate: `contract:actions-check` (#8) and `contract:action-manifest` (#9) both run `scripts/audit_action_manifest.mjs`.
- The 22nd entry is **not** Playwright collection; it is a static evidence-file verifier. Playwright collection lives in root script `gate:e2e:real` (`scripts/run_v25_real_gate.mjs`, `package.json:27`) and `frontend` script `test:e2e` (`playwright test`, `frontend/package.json:17`), neither of which is in `gate:all`.

## 22-row gate matrix

Legend: `R/O` = read-only; `W` = writes/side effects; `S` = subprocess spawn; `N` = network; `DB` = database operations; `EXEC` = shell/process execution. Risk is the pre-execution static classification.

| # | Gate name | Command (cwd) | Referenced files/config | Read-only / side effects | Risk | Exact reason |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | `backend:phpunit` | `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never` (`backend`) | `backend/phpunit.xml`; `backend/vendor/autoload.php`; `backend/tests/TestCase.php`; `backend/bootstrap/app.php`; 579 PHP test files (108 reference `RefreshDatabase`); `tests/Integration/IAM` excluded | **W + DB + S + EXEC + OS temp**. If env leaks: `RefreshDatabase` runs `migrate:fresh` on non-`:memory:` DB; install/demo/IAM tests mutate DB. Even isolated: writes `backend/.phpunit.result.cache`, `storage/logs/laravel.log` and test logs, `storage/app/private/private/reporting/*`, `storage/app/test-*`, OS temp; `exec()` tests spawn bash/node. | **UNSAFE** | `backend/phpunit.xml:30-47` has **0** `force="true"` attributes and no `cacheDirectory`, `LOG_CHANNEL`, or `FILESYSTEM_DISK` override. PHPUnit `PhpHandler.php:138-146` preserves inherited env when not forced. `gate:all` inherits `process.env`. 108 test files use `RefreshDatabase`; `RefreshDatabase.php:81-95` runs `migrate:fresh` when the configured DB is not `:memory:`; `ConfigurationUrlParser.php:41-61` lets a leaked `DB_URL` override driver/database/host. Also not read-only even under SQLite isolation (see F1–F4). |
| 2 | `backend:pint` | `.tools/php/php.exe vendor/bin/pint --test` (`backend`) | `backend/vendor/bin/pint`; `backend/pint.json` | **R/O**: `--test` compares formatting; no fix mode, no DB/network/spawn/cache configured. | **SAFE** | `pint.json` only configures preset/rules; `--test` does not write source files. No DB/env-dependent behavior found. |
| 3 | `backend:phpstan` | `.tools/php/php.exe -d memory_limit=1G vendor/bin/phpstan analyse --no-progress` (`backend`) | `backend/phpstan.neon`; `backend/phpstan-bootstrap.php`; paths `app`, `routes`, `database`, `tests`; Larastan | **R/O + possible OS-temp cache**: static analysis only; `phpstan-bootstrap.php` only sets `memory_limit` and `LARAVEL_VERSION`; no DB/network/exec. PHPStan normally writes a result cache under its default `tmpDir` (OS temp); `phpstan.neon` does not configure `tmpDir`. | **CONDITIONAL** | Product files are not modified; bounded PHPStan result-cache write to OS temp is inferred from PHPStan defaults (static uncertainty, not observed). |
| 4 | `backend:capability` | `.tools/php/php.exe artisan capability:audit` (`backend`) | `backend/app/Console/Commands/CapabilityAuditCommand.php`; `backend/tests/Authorization/endpoint_matrix.php`; capability/role-template catalogs; `backend/bootstrap/app.php`; real `backend/.env` via Laravel bootstrap | **R/O command + real-env boot**. Command reads routes/catalog/manifest; no DB query/exec/network found. But `artisan` runs with inherited env and loads real `backend/.env` (`APP_ENV` not set to `testing` by `gate:all`); any warning/error logging may write to configured log channel. | **CONDITIONAL** | Product command is read-only (no `DB::`/exec in `CapabilityAuditCommand.php`), but it boots production/real config rather than test config. Needs conditioning if real-env load/logging is unacceptable. |
| 5 | `backend:arch` | `.tools/php/php.exe artisan arch:test` (`backend`) | `backend/app/Console/Commands/ArchTestCommand.php`; `App\Shared\Architecture\ModuleBoundaryScanner`; `backend/app/Modules`; real `backend/.env` via bootstrap | **R/O command + real-env boot**. Static scan of `app/Modules`; no DB/exec/network found. Same real-`.env` boot and possible error logging as #4. | **CONDITIONAL** | Product command is read-only; `artisan` boot uses inherited env/real `.env` rather than test env. |
| 6 | `contract:openapi-lint` | `node deploy/scripts/openapi-lint.mjs` (`.`) | `deploy/scripts/openapi-lint.mjs`; `docs/openapi/openapi.yaml`; root `yaml` dependency | **R/O**: `readFileSync` + `yaml.parseDocument`; stdout/exit code only; no writes/spawn/network. | **SAFE** | Only reads the OpenAPI file and validates structure; `process.exit(1)` on lint failure only. |
| 7 | `contract:openapi-validate` | `pnpm openapi:validate` -> `redocly lint --config .redocly.yaml docs/openapi/openapi.yaml` (`.`) | `package.json:24`; `.redocly.yaml`; `docs/openapi/openapi.yaml`; `node_modules/@redocly/cli@2.82.0` | **R/O repo + N + user-home cache**. Redocly CLI 2.82.0 sends command telemetry (`com.redocly.command.ran`) over network unless `REDOCLY_TELEMETRY=off` or config `telemetry: off`; performs npm-registry update check and writes `~/.redocly` version cache when TTY/non-CI/unsuppressed. | **CONDITIONAL** | `.redocly.yaml` has no `telemetry: off`; `gate:all` sets no `REDOCLY_TELEMETRY=off` / `REDOCLY_SUPPRESS_UPDATE_NOTICE=true`. No product state mutation, but network egress/telemetry side effect (F6). |
| 8 | `contract:actions-check` | `pnpm actions:check` -> `node scripts/audit_action_manifest.mjs` (`.`) | `package.json:16`; `scripts/audit_action_manifest.mjs`; imports `scripts/generate_action_manifest.mjs`; `docs/generated/page-actions.json`; `action-input.json`; `registered-resources.json`; `docs/audit/2026-11-26-v2-action-gaps.json`; `docs/implementation/v27/action-disposition.csv`; registry/OpenAPI/catalog | **R/O**: validates generated artifacts against registry/OpenAPI/catalog in memory; no writes/spawn/network. | **SAFE** | `generate_action_manifest.mjs` has `writeFileSync` only inside `runCli()` (lines 2286-2293), guarded by a main-module check at line 2317; importing it from the audit does not run `runCli`. Audit `main()` only reads/validates. |
| 9 | `contract:action-manifest` | `node scripts/audit_action_manifest.mjs` (`.`) | Same as #8 | **R/O**: exact duplicate execution of #8. | **SAFE** | Duplicate of #8; same read-only validation path, no writes. Redundant runtime cost only. |
| 10 | `contract:openapi-check` | `pnpm openapi:check` -> `node scripts/frontend-workspace.mjs openapi:check` -> `pnpm --dir frontend run openapi:check` -> `node scripts/generate-api.mjs --check` (`.`) | `package.json:25`; `scripts/frontend-workspace.mjs:41-51`; `frontend/package.json:20`; `frontend/scripts/generate-api.mjs:93-161`; `docs/openapi/openapi.yaml`; committed `frontend/src/generated/api.ts` | **R/O repo + OS-temp W + S**. `--check` creates a temp dir under OS tmp (`mkdtempSync`, line 125), spawns `pnpm exec openapi-typescript` (line 93), writes temp `api.ts`, compares to committed file, and `rmSync`s temp dir in `finally` (line 161). No repo writes; pnpm may touch its own cache/store (not verified). | **CONDITIONAL** | Bounded temp-directory write and external process spawn; cleanup occurs in `finally`, so an abrupt kill could leave an OS-temp directory. Non-`--check` mode (writes `frontend/src/generated/api.ts`) is not invoked by `gate:all`. |
| 11 | `frontend:typecheck` | `pnpm typecheck` -> `node scripts/frontend-workspace.mjs typecheck` -> `pnpm --dir frontend run typecheck` -> `vue-tsc -b` (`.`) | `package.json:11`; `scripts/frontend-workspace.mjs`; `frontend/package.json:12`; `frontend/tsconfig.json`; `frontend/tsconfig.app.json:4`; `frontend/tsconfig.node.json:4` | **R/O source + ignored cache W**: `noEmit: true`, but `-b` writes `frontend/node_modules/.tmp/tsconfig.app.tsbuildinfo` and `tsconfig.node.tsbuildinfo`. No network/DB. | **CONDITIONAL** | Bounded build-info writes under `node_modules/.tmp` (ignored dependency cache); no source/product writes. |
| 12 | `frontend:lint` | `pnpm lint` -> `node scripts/frontend-workspace.mjs lint` -> `pnpm --dir frontend run lint` -> `eslint . --max-warnings=0` (`.`) | `package.json:12`; `scripts/frontend-workspace.mjs`; `frontend/package.json:13`; `frontend/eslint.config.js` | **R/O**: no `--cache`, no fix flag; ignores `dist`, `coverage`, `node_modules`, reports, `src/generated`. No writes/network/DB. | **SAFE** | Read-only lint; `--max-warnings=0` affects exit status only. |
| 13 | `frontend:unit` | `pnpm test:unit` -> `node scripts/frontend-workspace.mjs test:unit` -> `pnpm --dir frontend run test:unit` -> `vitest run` (`.`) | `package.json:13`; `scripts/frontend-workspace.mjs`; `frontend/package.json:15`; `frontend/vitest.config.ts`; 152 `frontend/tests/unit/**/*.spec.ts` | **R/O product + OS-temp W + S + possible dependency cache W**. jsdom; axios mocked in unit tests; no real network/DB. Three specs spawn Node scripts and write OS-temp fixtures (`moduleBoundaries.spec.ts:13`, `openapiGeneration.spec.ts:26`, `pageComponentUniqueness.spec.ts:202`); `openapiGeneration.spec.ts` also spawns pnpm/openapi-typescript. Vitest/Vite may write dependency cache under `node_modules`. | **CONDITIONAL** | Bounded temp/cache writes and local subprocess spawn; no product source or DB writes found. |
| 14 | `frontend:build` | `pnpm run build` with env `VITE_API_MODE=http` (`frontend`) -> `vue-tsc -b && vite build` | `package.json:29` (extra env); `frontend/package.json:11`; `frontend/vite.config.ts:7-13`; `frontend/tsconfig.*.json`; `frontend/dist` | **W (ignored build output) + cache W**: writes/overwrites `frontend/dist` (Vite default `emptyOutDir`) and `node_modules/.tmp` tsbuildinfo; no DB/network. `VITE_API_MODE=http` satisfies the production guard in `vite.config.ts:7-13`. | **CONDITIONAL** | Writes ignored build artifacts (`frontend/dist` exists; `.gitignore:27`), potentially replacing a local dist being served; no source/DB mutation. |
| 15 | `product:page-model` | `node scripts/audit_page_model.mjs` (`.`) | `scripts/audit_page_model.mjs`; imports `scripts/generate_route_disposition.mjs`; `frontend/src/router/registry.ts`; `frontend/src/modules/**/*.vue` | **R/O**: reads registry/Vue files, emits JSON. No writes/spawn/network. | **SAFE** | `writeFileSync`/`mkdirSync` in `generate_route_disposition.mjs` are only inside `main()` guarded at lines 609-617; import for `parseRegistryPages` is side-effect free. |
| 16 | `product:ui-primitives` | `node scripts/audit_ui_primitives.mjs` (`.`) | `scripts/audit_ui_primitives.mjs`; `frontend/src/**/*.vue`/`.css`/`.scss`; `node_modules/.pnpm/@vue+compiler-sfc@3.5.46/...` | **R/O**: parses SFC templates/CSS in memory, emits JSON. No writes/spawn/network. | **SAFE** | Uses `readFileSync`/`readdirSync` and compiler parse only; no write APIs in script. |
| 17 | `product:user-copy` | `node scripts/audit_user_copy.mjs` (`.`) | `scripts/audit_user_copy.mjs`; `frontend/src/modules/**/*.vue` | **R/O**: scans templates, emits JSON. No writes/spawn/network. | **SAFE** | Read-only file scan; no write APIs in script. |
| 18 | `product:page-components` | `node scripts/audit_page_components.mjs` (`.`) | `scripts/audit_page_components.mjs`; `scripts/audit_page_components_lib.mjs`; `frontend/src/router/registry.ts`; `pageComponents.ts`; module `pages/index.ts`; `.vue` files | **R/O**: parses registry/manifests and checks file existence, emits JSON. No writes/spawn/network. | **SAFE** | All logic reads files and stats paths; no write APIs. |
| 19 | `product:route-coverage` | `node scripts/audit_route_coverage.mjs` (`.`) | `scripts/audit_route_coverage.mjs`; `scripts/lib/clusterMembership.mjs`; `scripts/lib/gapMarkers.mjs`; registry/inventory/pageComponents; spawns `scripts/audit_page_components.mjs` | **R/O + S**: spawns one child Node process (`spawnSync(process.execPath, [audit_page_components.mjs])`, lines 167-175) that is itself read-only; emits JSON. No writes/network. | **CONDITIONAL** | Bounded read-only subprocess spawn. Coverage caveat: `gate:all` passes no `--require-mature`/`--require-capabilities`, so page-component/gap checks are warning-only in this mode. |
| 20 | `product:frontend-modules` | `node scripts/audit_frontend_modules.mjs` (`.`) | `scripts/audit_frontend_modules.mjs`; `frontend/src/modules`; `frontend/src/shared`; `frontend/src/components` | **R/O**: static import/boundary scan, emits JSON. No writes/spawn/network. | **SAFE** | Read-only source scan; no write APIs in script. |
| 21 | `product:single-company` | `node scripts/audit_single_company.mjs` (`.`) | `scripts/audit_single_company.mjs`; `backend/app`; `backend/routes`; `backend/database/seeders`; `frontend/src`; `docs/generated`; `docs/openapi/openapi.yaml` | **R/O**: static line scan, emits JSON. No writes/spawn/network. | **SAFE** | Read-only source scan; no write APIs in script. |
| 22 | `e2e:real-evidence` | `node scripts/verify_v25_real_gate_evidence.mjs` (`.`) | `scripts/verify_v25_real_gate_evidence.mjs`; `evidence/v25/release-browser-final-clean/{result.txt,summary.txt}`; `evidence/v25/release-browser-final-upgrade/{result.txt,summary.txt}` | **R/O filesystem, verifier only**: reads 4 existing evidence files and checks strings; exits 0/1. No Playwright, browser, network, or spawn. Outcome depends entirely on pre-existing files; no git HEAD/SHA/mtime check. | **CONDITIONAL** | Static verifier, not Playwright collection. Script lines 9-38 require `result.txt` to start with `PASS:` and `summary.txt` to contain `total=60 passed=60 failed=0 skipped=0`, but do not bind evidence to the current HEAD despite comment lines 5-8. Observed evidence files contain matching strings with mtime 2026-11-30, while audited HEAD is `190ee518`. Actual Playwright runner is `scripts/run_v25_real_gate.mjs` (`gate:e2e:real`), not in `gate:all`. |

## Config / bootstrap findings (paths and lines)

### F1 — CRITICAL: PHPUnit env isolation is not forced, and `gate:all` does not sanitize env

- `backend/phpunit.xml:30-47` declares `<env name="APP_ENV" value="testing"/>`, `APP_KEY`, `CACHE_STORE=array`, `DB_CONNECTION=sqlite`, `DB_DATABASE=:memory:`, `DB_URL=""`, `MAIL_MAILER=array`, `QUEUE_CONNECTION=sync`, `SESSION_DRIVER=array`, etc., but **none** has `force="true"` (`grep -c 'force=' backend/phpunit.xml` = 0).
- PHPUnit behavior (`backend/vendor/phpunit/phpunit/src/TextUI/Configuration/PhpHandler.php:133-149`): for each `<env>`, `putenv()` runs only when `$force || getenv($name) === false` (line 140), and `$_ENV[$name]` is set only when `$force || !isset($_ENV[$name])` (line 146). An inherited shell variable therefore wins.
- `package.json:29` passes `env: {...process.env, ...extra}`; `backend:phpunit` has no `extra`, so all parent `DB_*`, `APP_ENV`, `APP_KEY`, `CACHE_STORE`, `QUEUE_CONNECTION`, `SESSION_DRIVER`, `MAIL_MAILER`, `BROADCAST_CONNECTION`, etc. are inherited.
- Laravel env resolution:
  - `backend/vendor/laravel/framework/src/Illuminate/Foundation/Bootstrap/LoadEnvironmentVariables.php:20-33` loads `.env` (or `.env.{APP_ENV}` at lines 41-58) via Dotenv, unless config is cached.
  - `backend/vendor/laravel/framework/src/Illuminate/Support/Env.php:76-86` builds the repository with default adapters plus `PutenvAdapter`.
  - `backend/vendor/vlucas/phpdotenv/src/Repository/RepositoryBuilder.php:25-28` orders default readers as `ServerConstAdapter` (`$_SERVER`) then `EnvConstAdapter` (`$_ENV`); `PutenvAdapter` (`getenv`) is appended by `Env.php:81-83`.
  - `backend/vendor/vlucas/phpdotenv/src/Repository/Adapter/ServerConstAdapter.php:39-58` reads `$_SERVER` first.
  - `backend/vendor/vlucas/phpdotenv/src/Repository/Adapter/ImmutableWriter.php:53-59` refuses to overwrite variables already defined by any reader, so Dotenv's `.env` does not override phpunit-provided or inherited values.
- **Static inference**: with default `variables_order = "GPCS"` (`.tools/php/php.ini:646`), the PHP CLI SAPI populates `$_SERVER` from the process environment. PHPUnit's `<env>` handler only writes `putenv`/`$_ENV`, not `$_SERVER`. Therefore:
  1. Without `force="true"`, inherited shell values leak directly.
  2. Even adding `force="true"` alone may not override an inherited variable that is present in `$_SERVER` when Laravel's `ServerConstAdapter` reads it first. The robust fix is to **sanitize/override the child environment in the launcher** (or explicitly set safe `DB_*`/`APP_ENV` values in `spawnSync`'s `env`) and add `force="true"` as defense in depth. This `$_SERVER` nuance is a static inference; it was not runtime-tested by this audit.
- Contrast: `backend/phpunit.mysql.xml:24-40` uses `force="true"` on every env entry and sets `cacheDirectory=".phpunit.cache/mysql84"`. That config is not used by `gate:all`.
- No `.env.testing` exists in `backend/` (only `.env` and `.env.example`; contents not read). With `APP_ENV=testing` forced/isolated, Dotenv would load `.env` but immutable writes cannot override the phpunit-provided values. If `APP_ENV` leaks as another value and a matching `.env.{APP_ENV}` exists, `LoadEnvironmentVariables.php:41-58` may load that file.

### F2 — CRITICAL: `RefreshDatabase` can run `migrate:fresh` on a real DB if DB config leaks

- 108 PHP test files reference `RefreshDatabase` (`grep -rl RefreshDatabase backend/tests --include='*.php' | wc -l` = 108), including base classes:
  - `backend/tests/Support/PeopleTestCase.php:22`
  - `backend/tests/Support/PayrollTestCase.php:34`
  - `backend/tests/Support/LifecycleTestCase.php:23`
  - `backend/tests/Support/PlatformScenario.php:37`
  - `backend/tests/Support/Time/TimeTestCase.php:21`
  - `backend/tests/Feature/Authorization/AuthorizationTestSupport.php:38`
  - plus many `Feature/IAM/*` tests (`V27CatalogSyncTest.php:38`, `V27IamMigrationTest.php:35`, etc.) and `Integration/BackupRestoreSmokeTest.php:12`.
- `backend/vendor/laravel/framework/src/Illuminate/Foundation/Testing/RefreshDatabase.php`:
  - `usingInMemoryDatabase()` checks `config("database.connections.{$name}.database") === ':memory:'` (lines 51-58).
  - `refreshTestDatabase()` calls `migrateDatabases()` (lines 81-86), which calls `$this->artisan('migrate:fresh', ...)` (lines 108-112) whenever not already migrated; `migrate:fresh` drops all tables in the target DB.
- DB config resolution:
  - `backend/config/database.php:22` uses `env('DB_CONNECTION', 'sqlite')`; sqlite connection lines 37-42 use `env('DB_URL')` and `env('DB_DATABASE', database_path('database.sqlite'))`; mysql lines 49-56 use `env('DB_URL')`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`.
  - `backend/vendor/laravel/framework/src/Illuminate/Database/DatabaseManager.php:219-231` applies `ConfigurationUrlParser` to every connection config.
  - `backend/vendor/laravel/framework/src/Illuminate/Support/ConfigurationUrlParser.php:41-61`: a non-empty `url` overrides driver, database, host, port, username and password. A leaked `DB_URL` alone can redirect the nominal `sqlite` connection to another database.
- Leak scenarios:
  - Inherited `DB_CONNECTION` + `DB_DATABASE` (or `DB_URL`) -> tests connect to that DB; `RefreshDatabase` can drop/recreate its schema.
  - Inherited `DB_CONNECTION=mysql` alone (without `DB_DATABASE`/`DB_URL` leak) would leave phpunit's `DB_DATABASE=:memory:` in place (if not inherited), producing a likely connection failure to a MySQL database named `:memory:` rather than a real wipe — still unsafe/failing, but the destructive case requires `DB_DATABASE` or `DB_URL` to also leak or be absent from phpunit.xml.
  - No `.env` content is read by this audit; `.env` values alone do not override phpunit `<env>` values because of the immutable Dotenv writer, but variables **absent** from `phpunit.xml` (e.g., `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `LOG_CHANNEL`, `FILESYSTEM_DISK`) are loaded from `.env` when not inherited.
- The same suite also runs install/demo/IAM-mutation tests (see F4); under a leaked real DB those writes would hit the real DB as well.

### F3 — HIGH: `backend:phpunit` is not read-only even with correct SQLite isolation

Observed repository artifacts (stat only; not produced by this audit and not read as logs):
- `backend/.phpunit.result.cache` — 581,212 bytes, mtime 2026-12-25 15:13:50. `phpunit.xml` has no `cacheDirectory` and the gate command has no `--do-not-cache-result`; PHPUnit writes the result cache in `backend/`.
- `backend/storage/logs/laravel.log` — 961,739,279 bytes, mtime 2026-12-25 15:13:50. `phpunit.xml` sets no `LOG_CHANNEL`; `backend/config/logging.php:23` defaults to `stack`, `:57-60` stack defaults to `single`, and `:63-68` single writes `storage_path('logs/laravel.log')`. Request logging middleware and tests that log can append here.
- `backend/storage/app/private/private/reporting/` — 3,064 files observed. `backend/config/filesystems.php:18` defaults `FILESYSTEM_DISK` to `local`; `:35-41` sets local root to `storage_path('app/private')`. Import uploads go through `ImportJobService.php:111-119` -> `LocalPrivateFileStore.php:39-44` (`private/reporting/<random>-<name>`), and import tests such as `backend/tests/Feature/Imports/ImportPlatformTest.php` do not call `Storage::fake`. `Storage::fake('local')` is used in only 8 test files, and it writes under `storage/framework/testing/disks/...` (directory exists).
- `backend/storage/app/test-reconcile/report.json`, `test-rehearsal/report.json`, `test-rollback/plan.json` — observed (1 file each, mtime 2026-12-25 10:29). Written by:
  - `backend/tests/Feature/Migration/MigrationCommandsTest.php:87` (`storage_path('app/test-reconcile/report.json')`) and `:110` (`storage_path('app/test-rollback/plan.json')`);
  - `backend/tests/Feature/Migration/MigrationRehearsalTest.php:18` (`storage_path('app/test-rehearsal/report.json')`).
  These tests delete the directory before writing but do not remove the output afterward.
- `backend/tests/Feature/LogRedactionTest.php:46-77` and `:82-110` write and `unlink()` `storage/logs/redaction-test.log` and `storage/logs/request-line-test.log`. Cleanup is not in a `finally`; a mid-test failure can leave files behind.
- OS-temp writes (cleaned in normal paths): `tests/Feature/IAM/SeedCalendarCommandTest.php:19-34`, `tests/Feature/Imports/ImportPlatformSecurityTest.php:31-46` (and later temp fixtures), `tests/Feature/Migration/MigrationValidateTest.php:89-102`, `tests/Feature/Payroll/PayrollCommandTest.php:126-139`, `tests/Architecture/ArchTestCommandTest.php:17-32`, `tests/Architecture/ModuleScannerTest.php:18-19,201-222`, `tests/Unit/MySql84/RoleLockBarrierTest.php:25-33`, plus `tests/Contract/OpenApiLintCliTest.php:20-31`.

### F4 — HIGH: destructive / install / demo / IAM-mutation / exec patterns inside the PHPUnit matrix

All of the following are in suites selected by `backend/phpunit.xml` (unless noted). They do not run unless PHPUnit runs, but they define what `backend:phpunit` would execute once started.

- **Install (creates admin, roles, templates, reference data)**: `Feature/Install/InstallCommandTest.php:53,155,169,184` calls `hrms:install` (`backend/app/Modules/IAM/Console/Commands/InstallCommand.php:29,103-135`); also `Feature/Install/InstallCatalogDisplayMetadataTest.php:110`, `Feature/Install/InstallWorkflowTemplatesTest.php:64,132,174`, `Feature/IAM/SuperadminBaselineTest.php:30`, `Feature/IAM/V27CatalogSyncTest.php:2067,2088`, `Feature/DemoLiveOrganizationReuseTest.php:26`, `Feature/SeedChineseReferenceDataTest.php:30`.
- **Demo seed/reset and default seeding**:
  - `Feature/DemoSeedTest.php:13-30` seeds; `:44-58` calls `DemoSeeder::reset()`, which deletes shadow rows, migration runs/issues, `demo_datasets`, and `feature_flags` (`backend/app/Modules/Platform/Demo/Services/DemoSeeder.php:155-173`).
  - `Feature/Install/InstallAndDemoGuardTest.php:22` calls `db:seed --force`; `:36` calls `iam:seed-demo`.
  - `Unit/IAM/IamCommandsTest.php:78-79,152,183` calls `iam:seed-demo` (creates 7 demo users and authority bindings).
  - `Feature/Time/SeedDemoLeaveAccountsCommandTest.php`, `Feature/Payroll/SeedDemoPayrollRunCommandTest.php`, `Feature/People/SeedDemoApproversCommandTest.php` exercise demo seed commands.
- **IAM mutations**:
  - `Feature/IAM/V27IamMigrationTest.php:67` dry-run `iam:migrate-v27`; `:686-745` `--apply` paths (fail-closed in current tests, but the command is a migration writer).
  - `Feature/IAM/EmployeeSelfServiceRetirementMigrationTest.php:24-36` extends `Tests\TestCase` without `RefreshDatabase`, asserts `DB::connection()->getDriverName() === 'sqlite'` and `getDatabaseName() === ':memory:'` **before** running `migrate --path ...` — fail-closed against a leaked non-SQLite DB.
  - Extensive `iam:sync-catalog`, `iam:sync-capabilities`, `iam:seed-role-presets`, `iam:bind-role`, role/page/user permission writes in `Feature/IAM/*` and `Feature/Authorization/*` (all under `RefreshDatabase` except the guarded migration test).
- **Migration/shadow writes**: `Feature/Migration/MigrationCommandsTest.php` and `MigrationRehearsalTest.php` run `migrate:domain`/`migrate:rehearsal`/`migrate:reconcile`/`migrate:rollback-plan` against SQLite in-memory DB (with `RefreshDatabase`) and write report files into real `storage/app/test-*` (F3). `migrate:rollback-plan --execute` is asserted to fail without writing destructive SQL (`MigrationCommandsTest.php:110-130`).
- **`exec()` / external process inside selected tests**:
  - `backend/tests/Integration/BackupRestoreSmokeTest.php:20-31,67-80` uses `exec()` to run `bash deploy/scripts/backup_restore_smoke.sh <temp-sqlite>`. The script (`deploy/scripts/backup_restore_smoke.sh:27-46`) uses `mktemp -d`, `cp`, `sha256sum`, and `trap cleanup EXIT` (`rm -rf -- "$workdir"`); it does not modify the source DB. It is in the Integration suite (not excluded) and requires bash/Git Bash on Windows. Static risk: external process execution + temp copies; bounded.
  - `backend/tests/Contract/OpenApiLintCliTest.php:20-31,89,106` uses `exec()` to run `node --version` and `node deploy/scripts/openapi-lint.mjs <temp-spec>`; writes temp YAML fixtures and removes them. Read-only to repository; bounded.
- **`proc_open` tests excluded from default PHPUnit**: `tests/Integration/IAM/MySql84CatalogPublicationRaceTest.php:526`, `MySql84IamMutationConcurrencyTest.php:340`, `MySql84RoleReferenceDeleteConcurrencyTest.php:209`, `MySql84RoleWriterServiceConcurrencyTest.php:541`. `backend/phpunit.xml:17-20` excludes `tests/Integration/IAM`; PHPUnit resolves `<exclude>` relative to the config file (`Loader.php:1055-1062` + `:279-305`), so those 7 IAM MySQL integration tests are not selected. `phpunit.mysql.xml:15-17` is the separate runner that includes them.
- **Included concurrency test with MySQL guard**: `tests/Integration/Lifecycle/EmploymentHistoryConcurrencyTest.php:36-43` is in the Integration suite (not excluded). It skips when `DB::connection()->getDriverName() !== 'mysql'`; if driver is MySQL it calls `MySql84Environment::assertRunnerEnvironment()` (`tests/Support/MySql84/MySql84Environment.php:27-67`), which fail-closed requires `V27_MYSQL84_RUN_ID`, a run-scoped `v27_iam_mysql84_test_*` database, `DB_HOST=mysql`, `DB_PORT=3306`, `APP_TIMEZONE=UTC`, and refuses if the `factoryhr` schema is visible. Under leaked MySQL env without those guards it throws before writing; with a fully matching isolated runner env it would use `pcntl_fork` (line 59) and write to that run-scoped DB.
- **Unit tests loading app/bootstrap**: `tests/Unit/MySql84/RealEntrypointClientTest.php:15-24` requires `bootstrap/app.php` directly and calls `put`/`post` with empty cookie/CSRF, which throws `RuntimeException` before dispatch; `RoleLockBarrierTest.php:25-33` writes temp barrier files under `sys_get_temp_dir()` and removes them.

### F5 — MEDIUM: Artisan gates #4/#5 load real `.env` rather than testing env

- `backend/bootstrap/app.php:21-37` configures the app normally; `backend/tests/TestCase.php:18-27` only swaps test middleware and does not force env or DB.
- `backend:capability` (`CapabilityAuditCommand.php`) and `backend:arch` (`ArchTestCommand.php`) are read-only command implementations (no `DB::`, `exec`, `file_put_contents`, or network calls found), but `gate:all` invokes `artisan` with inherited env and no `APP_ENV=testing` override. Laravel will load real `backend/.env` (or `.env.{APP_ENV}`), loading production/developer config into the process. No DB connection was found in these command paths, but any bootstrap/error logging may write to the configured log channel.
- `backend/bootstrap/cache/` contains `packages.php` and `services.php` (no `config.php`), so `LoadEnvironmentVariables` will run (config is not cached).

### F6 — MEDIUM: `contract:openapi-validate` has network telemetry / update-check behavior by default

- Root `openapi:validate` (`package.json:24`) runs `redocly lint --config .redocly.yaml docs/openapi/openapi.yaml` via `pnpm`. `.redocly.yaml` extends `recommended` and sets two rules off; it does not disable telemetry.
- `node_modules/@redocly/cli/lib/chunks/52IISCIV.js:8` (minified, line 8) defines `Fe(e){return process.env.REDOCLY_TELEMETRY!=="off"&&e?.resolvedConfig.telemetry!=="off"}` and `Je(...)`, which calls `fetchWithTimeout` (`U(1e3)`) and then sends a `com.redocly.command.ran` CloudEvent via `otelTelemetry.send(...)` with command name, exit code, timing, Node/npm versions, CI/environment metadata, rule IDs, and an anonymous actor ID. The endpoint host is defined in `node_modules/@redocly/cli/lib/chunks/5EUM4YOR.js:7` (`https://otel.cloud.<redacted-host>`; host redacted in this transcript).
- `node_modules/@redocly/cli/lib/index.js:153` (minified) performs an update check: unless `NODE_ENV=test`, `CI`, non-TTY stderr, `LAMBDA_TASK_ROOT`, `REDOCLY_SUPPRESS_NOTIFICATIONS=true`, or `REDOCLY_SUPPRESS_UPDATE_NOTICE=true`, it fetches `https://registry.npmjs.org/@redocly/cli/latest` and writes a version cache under the user's home `.redocly` directory.
- `gate:all` sets none of `REDOCLY_TELEMETRY=off`, `REDOCLY_SUPPRESS_UPDATE_NOTICE=true`, or `CI=true`. Static conclusion: running `contract:openapi-validate` can perform outbound network requests and write a user-home cache. No product repo/DB mutation found.

### F7 — MEDIUM: frontend build/typecheck/unit side effects

- `frontend:build` (`frontend/package.json:11`) runs `vue-tsc -b && vite build` with `VITE_API_MODE=http` supplied by `gate:all` (`package.json:29`). `frontend/vite.config.ts:7-13` throws in production mode unless `VITE_API_MODE === 'http'`; the gate env satisfies this. Vite build writes/empties `frontend/dist` (directory currently exists; `.gitignore:27` ignores it) and may write Vite caches; `vue-tsc -b` writes tsbuildinfo (below). No network/DB.
- `frontend:typecheck` runs `vue-tsc -b`; `frontend/tsconfig.app.json:4` and `frontend/tsconfig.node.json:4` set `tsBuildInfoFile` under `frontend/node_modules/.tmp/`; `noEmit: true` prevents JS emission.
- `frontend:unit` runs `vitest run` (`frontend/package.json:15`) with `frontend/vitest.config.ts` (`environment: 'jsdom'`, `include: ['tests/unit/**/*.spec.ts']`, 152 spec files). Unit tests mock axios and contain no real fetch/network calls. Three specs spawn Node scripts and write OS-temp fixtures:
  - `frontend/tests/unit/moduleBoundaries.spec.ts:13` spawns `scripts/audit_frontend_modules.mjs`;
  - `frontend/tests/unit/openapiGeneration.spec.ts:26` spawns `frontend/scripts/generate-api.mjs` (including pnpm/openapi-typescript) with temp `--out`;
  - `frontend/tests/unit/pageComponentUniqueness.spec.ts:202` spawns `scripts/audit_page_components.mjs`.
  Temp directories are removed in `afterEach`/`finally`. Vitest/Vite may write dependency caches under `node_modules` (static inference, not verified).
- `frontend/scripts/generate-api.mjs` (`--check`, used by gate #10): lines 93-100 spawn `pnpm exec openapi-typescript <source> --output <temp>`; lines 125-161 create `mkdtempSync(resolve(tmpdir(), 'factoryhr-openapi-check-'))`, compare committed `frontend/src/generated/api.ts` with the temp output, and `rmSync` the temp dir in `finally`. Without `--check`, the script writes `frontend/src/generated/api.ts` (not invoked by `gate:all`; `frontend/tests/unit/openapiGeneration.spec.ts` always passes `--out <temp>` when generating).

### F8 — MEDIUM: gate #22 is a real-evidence verifier, not Playwright collection

- `scripts/verify_v25_real_gate_evidence.mjs:9-38` only:
  - checks existence of `evidence/v25/release-browser-final-clean/{result.txt,summary.txt}` and `...-upgrade/{...}`;
  - requires `result.txt` to start with `PASS:` and the first `total=` line to match `total=(\d+) passed=(\d+) failed=(\d+) skipped=(\d+)` with passed=60, failed=0, skipped=0.
- Despite its comment lines 5-8 ("committed exact-HEAD summaries"), it performs **no git HEAD/SHA comparison, no mtime freshness check, and no cryptographic integrity check**. A stale or hand-edited pair of text files can satisfy it.
- Static observation: both evidence directories contain `result.txt` = `PASS: 60 tests passed` and `summary.txt` first `total=` line `total=60 passed=60 failed=0 skipped=0`; file mtimes are 2026-11-30 01:25, while audited HEAD is `190ee518` (2026-12-25/26 worktree). This is an evidence-integrity concern, not an execution result from this audit.
- Actual Playwright collection is `scripts/run_v25_real_gate.mjs` (`package.json:27`, `gate:e2e:real`): it spawns `pnpm exec playwright test --config=playwright.real.config.ts --reporter=json` (`run_v25_real_gate.mjs:31-48`), writes `playwright-report.json`, `playwright-run.log`, `summary.txt`, and `result.txt` (lines 50, 96, 102, 108, 112). `frontend/playwright.real.config.ts` starts a Vite dev server and requires a running backend plus synthetic credentials. None of that is in `gate:all`.
- Therefore `gate:all` as written does not execute any browser/Playwright test; its last gate only re-verifies committed V2.5 evidence strings.

### F9 — LOW: script import safety / duplicate gates / scaffold-mode warnings

- `scripts/generate_action_manifest.mjs:23` imports `writeFileSync`, but all writes are inside `runCli()` (lines 2286-2293), invoked only by the main-module guard at line 2317. `scripts/audit_action_manifest.mjs` imports builder/validator functions without invoking `runCli`; #8/#9 are read-only.
- `scripts/generate_route_disposition.mjs:2` imports `mkdirSync`/`writeFileSync`, but writes are inside `main()` (lines 609-610), guarded at line 617. `scripts/audit_page_model.mjs` imports only `parseRegistryPages`; #15 is read-only.
- `scripts/audit_route_coverage.mjs` spawns `scripts/audit_page_components.mjs` (lines 167-175) and runs in default scaffold mode because `gate:all` passes no `--require-mature` or `--require-capabilities`; page-component failure and hardcoded-gap debt are emitted as `WARN`, not failures in that mode. This is a gate-strength concern, not a state-mutation risk.
- `scripts/audit_ui_primitives.mjs` dynamically imports a pinned compiler path under `node_modules/.pnpm/@vue+compiler-sfc@3.5.46/...`; read-only, but sensitive to dependency layout.
- `deploy/scripts/openapi-lint.mjs` and all `scripts/audit_*.mjs` except `audit_route_coverage.mjs` contain no write/spawn/network APIs; they only read files and write stdout.

## What must be fixed or conditioned before safe execution

### Blocking (must address before running `pnpm gate:all`)

1. **Make PHPUnit DB/env isolation fail-closed**:
   - In `gate:all` (`package.json:29`), give `backend:phpunit` an explicit sanitized env (override/delete `APP_ENV`, `APP_KEY`, `DB_CONNECTION`, `DB_DATABASE`, `DB_URL`, `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `CACHE_STORE`, `QUEUE_CONNECTION`, `SESSION_DRIVER`, `MAIL_MAILER`, `BROADCAST_CONNECTION`, `FILESYSTEM_DISK`, `LOG_CHANNEL`, `APP_DEBUG`, etc.) so inherited shell variables cannot leak. Because Laravel reads `$_SERVER` before `$_ENV`/`getenv` and PHPUnit `<env>` only writes `$_ENV`/`putenv`, overriding/sanitizing the child process environment is the reliable control.
   - In `backend/phpunit.xml:30-47`, add `force="true"` to every `<env>` entry (mirroring `backend/phpunit.mysql.xml:24-40`) and add explicit safe values for missing isolation keys (`FILESYSTEM_DISK`, `LOG_CHANNEL`, `DB_FOREIGN_KEYS`, `APP_DEBUG`, `APP_TIMEZONE`, etc.).
   - Add a PHPUnit bootstrap/preflight check (e.g., a small `tests/bootstrap.php` referenced by `phpunit.xml` `bootstrap=`) that fails closed before tests run unless effective `database.default` is `sqlite` and the selected connection database is exactly `:memory:`, and unless cache/session/queue/mail are `array`/`sync`/`array`/`array` as intended. Verify `DB_URL` is empty/absent.
   - Do not run `backend:phpunit` with an unsanitized shell; do not rely on `.env` alone to keep tests safe.
2. **Decide and contain PHPUnit's non-read-only side effects**:
   - Pass `--do-not-cache-result` (or set `cacheDirectory` to an OS-temp directory) to avoid writing `backend/.phpunit.result.cache`.
   - Override `LOG_CHANNEL=null` or `stderr` (or point logs to an OS-temp path) so the gate does not append to `backend/storage/logs/laravel.log` (currently 961,739,279 bytes) or leave `redaction-test.log`/`request-line-test.log`.
   - Point `FILESYSTEM_DISK` at an isolated temp disk or add `Storage::fake('local')` coverage for import tests, so uploads do not accumulate under `backend/storage/app/private/private/reporting/` (3,064 existing files). Similarly isolate/clean the `storage/app/test-reconcile|test-rehearsal|test-rollback` outputs.
   - Explicitly accept or condition the `exec()` tests (`BackupRestoreSmokeTest` -> bash script; `OpenApiLintCliTest` -> node) and OS-temp fixture tests; they are bounded, but they are external process executions inside the PHPUnit gate.
3. **Prevent unintended network egress in `contract:openapi-validate`**:
   - Set `REDOCLY_TELEMETRY=off` and `REDOCLY_SUPPRESS_UPDATE_NOTICE=true` (and optionally `CI=true`) in the gate env for `contract:openapi-validate`, or add `telemetry: off` to `.redocly.yaml` (verify Redocly config key support in the pinned version). Otherwise Redocly CLI 2.82.0 can send telemetry and perform an npm-registry update check.
4. **Do not treat gate #22 as Playwright/browser evidence execution**:
   - Either add the real collection gate (`scripts/run_v25_real_gate.mjs` / `gate:e2e:real`, with a running stack and credentials) to the matrix with explicit preconditions, or rename/relabel #22 as a static evidence-file integrity check.
   - If #22 is meant to prove exact-HEAD execution, extend `scripts/verify_v25_real_gate_evidence.mjs` to require a recorded commit SHA equal to current `HEAD` (and reject stale/edited evidence), rather than only regex-matching `PASS:`/`total=60 ...`.

### Conditioning (bounded side effects / explicit acceptance)

5. **Artisan gates #4/#5**: run with a sanitized/test env (`APP_ENV=testing`, safe `LOG_CHANNEL`) or explicitly accept that they load real `backend/.env` config. Command code is read-only, but real-env boot can load secrets into memory and error logging can write to the configured channel.
6. **`frontend:build`**: explicitly accept that it writes/empties `frontend/dist` (ignored) and `node_modules/.tmp` tsbuildinfo; ensure no local server is depending on the current `frontend/dist` contents, or build into a temp `outDir`.
7. **`frontend:typecheck` / `frontend:unit`**: accept tsbuildinfo/Vite cache and OS-temp fixture writes; unit tests spawn local read-only Node scripts and pnpm/openapi-typescript.
8. **`contract:openapi-check`**: accept OS-temp directory + `pnpm exec openapi-typescript` spawn; ensure temp cleanup on abrupt termination is acceptable.
9. **`backend:phpstan`**: accept possible PHPStan result cache in OS temp; optionally configure `tmpDir` to a known temp path.
10. **`product:route-coverage`**: accept the read-only child Node spawn; consider adding `--require-mature`/`--require-capabilities` if the gate is intended to enforce, not merely warn on, page-component/gap coverage.

## Static concerns and uncertainties

- **No execution performed**: no gate, test, PHPUnit, Artisan, install, server, browser, API, DB, network, or package-manager command was run. The `PASS: 0` / `FAIL: 0` values reflect that nothing was executed, not product quality.
- **Actual `.env` not read**: only its existence (and `.env.example`) was noted. Whether the invoking shell currently exports any `DB_*`, `APP_ENV`, `CACHE_*`, `QUEUE_*`, `SESSION_*`, `MAIL_*`, `FILESYSTEM_DISK`, or `LOG_*` variables was not inspected; the critical risk is conditional on such leaks or on unsafe future invocation.
- **`$_SERVER` precedence nuance**: PHPUnit `<env force="true">` updates `putenv`/`$_ENV`, not `$_SERVER`; Laravel's default adapter order reads `$_SERVER` first. The conclusion that launcher sanitization is required in addition to `force="true"` is based on static inspection of PHPUnit, phpdotenv and Laravel code plus PHP CLI `variables_order = "GPCS"`; it was not runtime-tested here.
- **PHPStan cache**: `backend/phpstan.neon` does not set `tmpDir`; the OS-temp cache behavior is inferred from PHPStan defaults, not observed.
- **pnpm wrapper**: `pnpm run/exec` may touch its store/cache or perform its own update checks depending on configuration; this was not verified statically in `node_modules`.
- **Redocly telemetry endpoint**: host string is redacted in this transcript; source shows an `otel.cloud.<redacted>` telemetry URL and `registry.npmjs.org` update URL. Exact runtime network behavior depends on env (`CI`, TTY, `REDOCLY_TELEMETRY`, `REDOCLY_SUPPRESS_UPDATE_NOTICE`).
- **Evidence freshness**: `evidence/v25/release-browser-final-{clean,upgrade}` files are dated 2026-11-30 and contain passing 60/60 strings; current audited HEAD is `190ee518`. The verifier would statically match those strings (not executed here), but they do not demonstrate current-HEAD execution.
- **Test counts**: 579 PHP test files total; 108 reference `RefreshDatabase`; 7 tests under `tests/Integration/IAM` are excluded by `phpunit.xml`; 152 frontend unit specs. Counts are static file counts, not executed test counts.
- **Non-excluded MySQL concurrency test**: `tests/Integration/Lifecycle/EmploymentHistoryConcurrencyTest.php` is included by `phpunit.xml` but skips unless the DB driver is `mysql`; `phpunit.xml` has no `failOnSkipped`, so on SQLite it would be skipped without failing the gate. Not a mutation risk under isolated SQLite; noted for completeness.
- **Observed artifacts**: sizes/mtimes of `.phpunit.result.cache`, `storage/logs/laravel.log`, `storage/app/private/private/reporting/*`, and `storage/app/test-*` are pre-existing filesystem observations, not evidence that this audit executed anything.

```text
EXECUTED: none
PASS: 0
FAIL: 0
```
