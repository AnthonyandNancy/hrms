# HRMS V1.0 — 生产基线

本仓库是 HRMS V1.0 的生产基线：已批准架构与实现按同一套代码、同一套门禁交付，默认安装路径不依赖任何演示数据。

基线包含以下已落地能力：

- modular monolith with enforceable module boundaries;
- `/v1` response envelope, stable error codes and request correlation;
- audit, outbox, idempotency and file metadata primitives;
- public health and metadata endpoints with an OpenAPI 3.1 contract;
- architecture, capability-coverage and contract quality gates;
- CI, deployment and backup/restore skeletons.

管理后台覆盖 IAM、人员与任职、Workflow、假勤、薪酬、人才、通知和报表。人才模块包含招聘、培训和绩效页面。

## Prerequisites

- PHP 8.4 with `pdo_sqlite`, `pdo_mysql`, `mbstring`, `intl`, `bcmath`, `opcache`, `pcntl`
- Composer 2
- Node.js 24 and pnpm 10
- SQLite for local development; MySQL 8.4 for production parity
- Redis 7 and an S3-compatible object store (MinIO locally) for the full stack
- Bash and `sha256sum` for the backup/restore smoke script
- Docker with Compose v2 for the optional container stack; the PHP test suite does not require Docker

## Setup

```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate --seed
```

Local development uses SQLite (`DB_CONNECTION=sqlite`, `backend/database/database.sqlite`). Set `APP_TIMEZONE=UTC`; business dates are evaluated in the `company_profile` IANA timezone by application code, never by changing the process timezone.

The product is a **single-company instance**: there is no tenant, legal entity or company switcher (ADR-0034). Company name, timezone and currency live in the singleton `company_profile` table.

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm openapi:lint
pnpm openapi:validate
```

The Compose stack validates with placeholder values and needs no committed secrets:

```bash
docker compose -f deploy/compose/docker-compose.yml config --quiet
cd deploy/compose
cp .env.example .env   # optional local overrides; ignored by git
```

Run frontend typecheck, lint, unit tests, Playwright and OpenAPI generation through the root pnpm scripts. The Vue workspace is in `frontend/`.

## Test and quality commands

Run from `backend/` unless noted:

```bash
php artisan test
vendor/bin/pint --test
vendor/bin/phpstan analyse
php artisan capability:audit
php artisan arch:test
cd ..
pnpm openapi:lint
pnpm openapi:validate
```

`composer test` runs the Laravel suite after clearing cached config.

## Directory map

```text
backend/                 Laravel 13 application
  app/Modules/           One directory per bounded context
  app/Shared/            Cross-cutting primitives (no business rules)
  app/Console/Commands/  arch:test and capability:audit gates
  database/migrations/   Forward-only schema migrations
  routes/api.php         /v1 routes
  tests/                 Unit, Feature, Contract, Integration, Architecture
docs/
  01-architecture.md     Layer, ownership and dependency rules
  adr/                   Accepted architecture decision records
  openapi/               OpenAPI 3.1 contract source
deploy/
  compose/               Local/staging Compose stack
  docker/                PHP, Nginx and ini configuration
  scripts/               OpenAPI lint and backup/restore smoke checks
.github/workflows/       CI and security gates
scripts/                 Root workspace helpers
```

## Documentation

- [Solution: first-principles reconstruction](docs/HRMS_V1.0_解决方案_第一性原理重构.md)
- [30-week implementation plan](docs/HRMS_V1.0_实施计划_30周路线图.md)
- [Architecture overview](docs/01-architecture.md)
- [Permissions model](docs/02-permissions.md)
- [Data model](docs/03-data-model.md)
- [UI guidelines](docs/05-ui-guidelines.md)
- [Business rules](docs/07-business-rules.md)
- [Joint audit and acceptance plan](docs/10-joint-audit-acceptance.md)
- [Acceptance report (evidence)](evidence/acceptance-report.md)
- [OpenAPI contract](docs/openapi/openapi.yaml)
- [Cutover runbook](docs/runbooks/cutover.md)
- [Rollback runbook](docs/runbooks/rollback.md)
- [Hypercare runbook](docs/runbooks/hypercare.md)

### Architecture decision records

The approved plan (section 15) mandates ADR-0001–ADR-0015. All fifteen are Accepted:

| ADR | Topic |
| --- | --- |
| [ADR-0001](docs/adr/0001-modular-monolith.md) | Modular monolith with enforced module boundaries |
| [ADR-0002](docs/adr/0002-person-employment-assignment.md) | Person–Employment–Assignment and the legal-entity employer boundary |
| [ADR-0003](docs/adr/0003-time-semantics-and-business-calendar.md) | Four timelines, half-open validity, legal-entity business dates |
| [ADR-0004](docs/adr/0004-capability-anchor-authorization.md) | Capability × Anchor authorization with field profiles |
| [ADR-0005](docs/adr/0005-case-decision-effect.md) | Case–Decision–Effect with domain-owned lifecycle effects |
| [ADR-0006](docs/adr/0006-leave-ledger-and-close.md) | Append-only leave ledger in signed integer minutes |
| [ADR-0007](docs/adr/0007-payroll-run-correction-boundaries.md) | Payroll run states, immutable finalization and corrections |
| [ADR-0008](docs/adr/0008-outbox-idempotency-events.md) | Transactional outbox, idempotency keys and event contracts |
| [ADR-0009](docs/adr/0009-files-sensitive-data-privacy.md) | Files, sensitive data, export scope and privacy |
| [ADR-0010](docs/adr/0010-migration-and-cutover.md) | Migration order, shadow rehearsal and cutover |
| [ADR-0011](docs/adr/0011-deployment-observability.md) | Deployment, backup and observability baseline |
| [ADR-0012](docs/adr/0012-configuration-and-feature-release.md) | Configuration boundary and feature/capability release |
| [ADR-0013](docs/adr/0013-identity-session-mfa-breakglass.md) | Identity, sessions, MFA, SSO and break-glass |
| [ADR-0014](docs/adr/0014-payroll-calculation-rounding-statutory.md) | Payroll calculation, rounding and statutory parameters |
| [ADR-0015](docs/adr/0015-retention-deletion-legal-hold.md) | Retention, deletion and legal hold |

The approved solution and plan are authoritative; this README does not replace their governance and sign-off requirements.

## First run

The supported production birth path is the idempotent installer. It creates
reference data and exactly one administrator, and **zero** employees, payroll
runs or workflow cases:

```bash
cd backend
php artisan hrms:install   --company-code=ACME-CN --company-name="Acme China"   --country=CN --timezone=Asia/Shanghai --currency=CNY   --admin-username=installer --admin-email=installer@example.test   --admin-password="$(cat /run/secrets/admin_password)"   --annual-days=10.00 --legal-basis="Company policy appendix A"
```

Statutory payroll parameters are **not** fabricated by a production install.
In `APP_ENV=production`, the installer always records
`payroll_parameters=SKIPPED`, even when `--approved-by` and `--payroll-year` are
supplied. An authorized payroll administrator must record official, legally
approved schedules through `POST /v1/payroll/statutory-parameters` using the
existing Payroll API; do not use DEMO values for real payroll.

The `payroll:seed-parameters` command is restricted to `local`, `development`
and `testing`. For synthetic demonstrations only, pass both `--approved-by`
and `--payroll-year` to the installer, or run
`php artisan payroll:seed-parameters --year=<year> --approved-by=<user-id>`.
The reference Compose deploy reads `APPROVED_BY` and `PAYROLL_YEAR` from the
deployment environment (see `deploy/compose/.env.example`). These options do
not enable DEMO seeding in production. Without both options, installation
records `payroll_parameters=SKIPPED` and warns instead of inventing values.

安装后，在用户管理中为指定审批账号分配人事管理员角色并选择「按当前待办授权」。就绪探针的 `data.workflow_assignees` 报告配置状态。

默认配置下（`IAM_MFA_ENABLED=false`）登录只需账号与密码，安装器不创建 TOTP 因子，
`POST /v1/auth/login` 直接签发会话（见 ADR-0038）。设置 `IAM_MFA_ENABLED=true`
后，特权账号与持有 P2/P3 绑定的账号会被要求先完成 `POST /v1/auth/mfa/challenge`，
安装器也会在控制台打印一次性的 TOTP 密钥与恢复码。

### Upgrade deployment note for the system-permissions page grant

The installer seeds built-in role presets only during first-run installation;
re-running `hrms:install` is **not** the upgrade repair procedure. On an existing
published catalog, `iam:sync-catalog` introduces the newly compiled
`system-permissions` page as `DRAFT`; seeding before a protected page publication
intentionally does not grant it. An authorized IAM administrator must publish the
page through the existing page-administration API, then rerun the idempotent preset
seed so an eligible existing `SYSTEM_ADMIN` receives only the missing page grant.

First, synchronize the compiled catalog and inspect the newly added page:

```bash
cd backend
php artisan iam:sync-catalog --reason="add system-permissions page"
curl --fail-with-body -b "$SESSION_COOKIE" \
  -H "X-CSRF-Token: $CSRF_TOKEN" \
  "http://localhost:8000/v1/system/pages/system-permissions"
```

Then publish the DRAFT using the version values returned by the page record and
current page listing. Authenticate as an active `SYSTEM_ADMIN` (or other actor with
company-anchored `iam.page.publish` authority), complete MFA enrollment and a fresh
step-up, and submit the session CSRF token plus a unique idempotency key:

```bash
curl --fail-with-body -X POST -b "$SESSION_COOKIE" \
  -H "Content-Type: application/json" \
  -H "X-CSRF-Token: $CSRF_TOKEN" \
  -H "Idempotency-Key: publish-system-permissions-<unique-value>" \
  -d '{"expected_version":<page-version>,"catalog_version":<published-catalog-version>,"reason":"Publish compiled system-permissions page"}' \
  "http://localhost:8000/v1/system/pages/system-permissions/publish"

php artisan iam:seed-role-presets
```

Do not send the seed command until the protected publish request returns `ACTIVE`.
The seed command preserves other ordinary roles, grants and metadata. The repair is a
no-op when the grant already exists, the page is not active/published, or
`SYSTEM_ADMIN` is not an active normal role. The pre-existing protected
`SUPER_ADMIN` seed policy continues to receive active pages; that is separate from
the additive existing-`SYSTEM_ADMIN` repair. Verify `/system/permissions` access after
deployment.

`deploy/scripts/docker_up.sh` runs the installer by default. It requires
`ADMIN_PASSWORD`, `COMPANY_CODE`, `COMPANY_NAME`, `ADMIN_USERNAME`,
`ADMIN_EMAIL`, `ANNUAL_DAYS` and `LEGAL_BASIS`. `DB_DATABASE` must identify the
intended application database and match the connection the PHP container uses.

The script is a **fresh-instance installer**, not an upgrade command. It builds
images, starts only MySQL with a bounded health wait, and performs a read-only
root-client preflight before any schema mutation or long-lived application
service start. It then runs a CLI-only Laravel probe in the same runtime image
and pinned connection environment used by migrations and install; the probe
compares the effective write PDO's driver, host, port, schema and MySQL server
UUID with the root preflight. `DB_URL`, `DB_SOCKET` and cached Laravel config
cannot silently redirect this first-install path. Automatic migrations and
installation proceed only when the target database contains no application
tables and no migration history and the Laravel write target matches. Existing,
partially initialised, unreadable or identity-mismatched databases fail closed
before migrations or installation and must go through a separately approved
controlled upgrade. The persistent PHP/worker/scheduler/nginx services start
only after successful installation. The script's gate does not protect direct
`docker compose up`, staging deployments or other deployment mechanisms.

`--reset` is **disabled** and rejected before any Docker operation. The reference
Compose `mysql-data` volume is persistent; Compose project/resource labels and a
matching database/server identity cannot prove that a database is exclusively
owned and safe to destroy. No reset/drop is performed by `docker_up.sh`, and this
path must not be used to reset an existing or shared database. Reintroducing a
reset operation requires an approved, self-created disposable lifecycle with a
provable exclusive-ownership and concurrent-access boundary.

`--demo` is for explicit non-production environments only; it refuses when the
resolved Compose `APP_ENV` is `production`. It shares the same fresh database
and Laravel target gates and one-off migration/install path before demo seeds
run.

V2.7 upgrade sequencing is **not an automated install side effect**. First
review the generated/read-only contract with `iam:sync-catalog --dry-run`, then
run the explicit, approved `hrms:install` path only for a new instance. For a
legacy upgrade, `iam:migrate-v27 --dry-run` currently reports inventory and
blockers only. No authoritative Step 3 mapping or transactional migration
executor is included yet, so `iam:migrate-v27 --apply` is deliberately disabled
and must not be attempted in production or against any shared/persistent DB.
A future upgrade requires approved mapping, restricted backup/restore evidence,
write-freeze confirmation, disposable-copy rehearsal, business reconciliation,
and release approval; it is not run by the regular install/migrate commands.

## Optional demo dataset

Demo accounts are **local-only** and must never be enabled in a deployed
environment. `docker_up.sh --demo` (or the commands below with an
operator-supplied `DEMO_SEED_PASSWORD`, at least 12 characters) loads the
synthetic dataset; this is never the default path:

```bash
cd backend
php artisan iam:seed-demo      # 合成演示账号（仅本地）
php artisan people:seed-demo   # synthetic org, people, assignments and terms
php artisan talent:seed-demo
php artisan time:seed-demo     # synthetic annual leave accounts + opening balances
php artisan people:seed-demo-approvers  # link the demo manager account to manager employments
```

`docker_up.sh --demo` runs those module seeds and the synthetic DEMO statutory
payroll parameters (`APPROVED_BY=1`, `PAYROLL_YEAR=2026` by default; override
with those environment variables) so the leave and payroll lock/calculate
loops work immediately on a local demo instance. The production reference
path never seeds those values by default.

Prefer the manual migration dataset? Run `demo:seed --live` to import the
12-person dataset into live business tables (`demo:seed` **without** `--live`
stays in SHADOW rehearsal mode and `demo:verify` reports the mode honestly).
After `demo:seed --live`, run `time:seed-demo` and
`people:seed-demo-approvers` so demo leave accounts and manager approval
account links exist for the imported dataset.

## Honest scope status

代码证据与组织级门禁分别记录在 `evidence/acceptance-report.md`。下表只描述
本仓库当前可验证的实现状态，未完成的外部依赖单独列出，不做"已完成"表述。

| Area | Status |
| --- | --- |
| Platform envelope, request id, errors, health/meta | Implemented and tested |
| Audit, outbox, idempotency, file metadata | Audit and outbox HTTP query surfaces implemented; file metadata read-only |
| Module boundary and capability gates | Implemented and enforced (`arch:test`, `capability:audit`) |
| OpenAPI contract | 当前计数由 `pnpm openapi:lint` 输出 |
| IAM (sessions, MFA, break-glass, access review) | Implemented and tested |
| Organization, People, terms, assignments | Implemented and tested, as-of reads |
| Workflow Case–Decision–Effect | Implemented and tested, closed case-type → template mapping |
| Time, attendance, leave ledger | Implemented and tested; ledger reconciled |
| Payroll runs, corrections, payslips | Implemented and tested; bank/tax CSV adapters only |
| Recruitment / performance / training thin slices | 招聘、绩效和培训均有管理工作台，验收状态见当前签核 |
| Engagement notices, reporting, exports | Implemented and tested |
| Frontend (Vue 3 + TS strict) | 已实现。单测、构建和真实后端 E2E 结果见当前签核 |
| Payroll parallel run against a real legacy export | **Not executed** — no legacy file; command exits 2 by design |
| Real IdP/OIDC, bank/tax filing, payslip PDF, HA, KMS, MySQL PITR, pen-test, S-01–S-08 sign-offs | Organizational/external gates, not fabricated here |
